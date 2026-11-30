"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.generate = generate;
const path = __importStar(require("path"));
const compiler_1 = require("./compiler");
const compileDb_1 = require("./compileDb");
const qt_1 = require("./qt");
const util_1 = require("./util");
/** Flags that GCC puts into compile_commands.json but clang does not understand. */
const GCC_ONLY_FLAGS = [
    '-fno-keep-inline-dllexport',
    '-mno-direct-extern-access',
    '-fconcepts-diagnostics-depth=*',
    '-fmodules-ts',
    '-fmodule-mapper=*',
    '-fdeps-format=*',
    '-fdeps-file=*',
    '-fdeps-target=*'
];
const QUIET_FLAGS = ['-Wno-unknown-warning-option', '-Wno-unused-command-line-argument', '-Wno-attributes'];
function generate(folderPath) {
    const folder = (0, util_1.norm)(folderPath);
    const summary = [];
    const warnings = [];
    const defines = [];
    const includes = [];
    const systemIncludes = [];
    let std;
    let compiler;
    let compilationDatabase;
    let qtModules = [];
    let qtVersion;
    const hints = (0, qt_1.analyzeProject)(folder);
    // 1. compile_commands.json is the most reliable source of flags.
    const db = (0, compileDb_1.findCompileDb)(folder);
    if (db) {
        const rel = path.relative(folder, db.dir).replace(/\\/g, '/');
        compilationDatabase = rel === '' ? '.' : path.isAbsolute(rel) ? db.dir : rel;
        const flags = (0, compileDb_1.extractFlags)(db, folder);
        defines.push(...flags.defines);
        includes.push(...flags.includes);
        systemIncludes.push(...flags.systemIncludes);
        std = flags.std;
        if (flags.compiler) {
            const exe = (0, compiler_1.resolveCompiler)(flags.compiler);
            if (exe)
                compiler = (0, compiler_1.probeCompiler)(exe);
        }
        const qtDirs = new Map(systemIncludes.map(p => path.basename(p)).filter(n => /^Qt[A-Z]/.test(n)).map(n => [n.toUpperCase(), n]));
        qtModules = defines
            .map(d => d.match(/^-DQT_(\w+)_LIB$/)?.[1])
            .filter((m) => !!m)
            .map(m => qtDirs.get('QT' + m) ?? 'Qt' + m.charAt(0) + m.slice(1).toLowerCase());
        summary.push(`compile_commands.json: ${compilationDatabase}`);
    }
    // 2. No database: figure out Qt ourselves.
    if (!db && hints.mentionsQt) {
        const qt = (0, qt_1.findQt)(hints.qtVersion);
        if (!qt) {
            warnings.push('Проект использует Qt, но установка Qt не найдена (нет qmake в PATH).');
        }
        else {
            qtVersion = qt.version;
            const mods = (0, qt_1.resolveQtModules)(hints, qt);
            qtModules = mods;
            if (mods.length > 0) {
                defines.push(...mods.map(qt_1.qtDefine));
                if (process.platform === 'win32')
                    defines.push('-DUNICODE', '-D_UNICODE');
                systemIncludes.push(qt.headersDir, ...mods.map(m => `${qt.headersDir}/${m}`));
                if (qt.mkspecDir)
                    systemIncludes.push(qt.mkspecDir);
                compiler = (0, compiler_1.findDefaultCompiler)(qt.binDir);
            }
        }
    }
    compiler ??= (0, compiler_1.findDefaultCompiler)();
    if (!compiler)
        warnings.push('Компилятор C++ (g++/clang++) не найден в PATH.');
    // 3. Project's own headers.
    const local = [folder, `${folder}/include`, `${folder}/src`].filter(util_1.isDir);
    const allIncludes = [...local, ...includes].filter((p, i, a) => a.indexOf(p) === i);
    // 4. Compiler's standard library headers (needed for MinGW on Windows).
    if (compiler && compiler.kind !== 'msvc')
        systemIncludes.push(...compiler.systemIncludes);
    const allSystem = systemIncludes.filter((p, i, a) => a.indexOf(p) === i && !allIncludes.includes(p));
    // 5. Language standard.
    std ??= hints.std ?? 'c++17';
    const stdNum = parseInt(std.replace(/\D/g, ''), 10);
    if ((qtVersion === 6 || hints.qtVersion === 6) && stdNum < 17 && stdNum > 11)
        std = 'c++17';
    // ---- Compose flags ----
    const add = [];
    const isMsvc = compiler?.kind === 'msvc';
    if (isMsvc)
        add.push('--driver-mode=cl');
    else if (compiler?.target)
        add.push(`--target=${compiler.target}`);
    add.push(isMsvc ? `/std:${std}` : `-std=${std}`);
    add.push(...defines.filter((d, i, a) => a.indexOf(d) === i));
    add.push(...allIncludes.map(p => `-I${p}`));
    for (const p of allSystem)
        add.push('-isystem', p);
    if (!isMsvc)
        add.push(...QUIET_FLAGS);
    // ---- Summary ----
    if (qtModules.length > 0) {
        const v = qtVersion ?? hints.qtVersion;
        summary.unshift(`Qt${v ?? ''}: ${qtModules.map(m => m.replace(/^Qt/, '')).join(', ')}`);
    }
    else {
        summary.unshift('без Qt');
    }
    if (compiler)
        summary.push(`${path.basename(compiler.path)}${compiler.target ? ` (${compiler.target})` : ''}`);
    summary.push(std.replace(/^gnu/, 'c').toUpperCase());
    // ---- YAML ----
    const lines = [];
    lines.push(`# Сгенерировано Clangd Config Assistant: ${summary.join(' | ')}`);
    lines.push('CompileFlags:');
    if (compilationDatabase)
        lines.push(`  CompilationDatabase: ${q(compilationDatabase, true)}`);
    if (compiler)
        lines.push(`  Compiler: ${q(compiler.path, true)}`);
    lines.push('  Add:');
    for (const f of add)
        lines.push(`    - ${q(f)}`);
    if (db && !isMsvc) {
        lines.push('  Remove:');
        for (const f of GCC_ONLY_FLAGS)
            lines.push(`    - ${q(f)}`);
    }
    lines.push('Documentation:');
    lines.push('  CommentFormat: Doxygen');
    lines.push('');
    return { yaml: lines.join('\n'), summary, warnings };
}
/** YAML scalar: plain when safe, otherwise double-quoted. */
function q(s, forceQuote = false) {
    const safe = /^[A-Za-z0-9_\-+=.\/\\:,()~@ ]+$/.test(s) && !/: | #|:$|^[\s-]*$/.test(s) && !/^\s|\s$/.test(s);
    return safe && !forceQuote ? s : JSON.stringify(s);
}
//# sourceMappingURL=generator.js.map