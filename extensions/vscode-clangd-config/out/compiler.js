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
exports.probeCompiler = probeCompiler;
exports.resolveCompiler = resolveCompiler;
exports.findDefaultCompiler = findDefaultCompiler;
const path = __importStar(require("path"));
const util_1 = require("./util");
const MSVC_RE = /(^|[\\/])(cl|clang-cl)(\.exe)?$/i;
function probeCompiler(exe) {
    if (MSVC_RE.test(exe)) {
        return { path: (0, util_1.norm)(exe), kind: 'msvc', systemIncludes: [] };
    }
    const ver = (0, util_1.run)(exe, ['--version']);
    if (!ver.ok)
        return undefined;
    const kind = /clang/i.test(ver.stdout) ? 'clang' : 'gcc';
    const target = (0, util_1.run)(exe, ['-dumpmachine']).stdout.trim() || undefined;
    const r = (0, util_1.run)(exe, ['-E', '-x', 'c++', '-', '-v'], '');
    const lines = (r.stderr + '\n' + r.stdout).split(/\r?\n/);
    const systemIncludes = [];
    let inList = false;
    for (const raw of lines) {
        const line = raw.trim();
        if (line.startsWith('#include <...> search starts here')) {
            inList = true;
            continue;
        }
        if (!inList)
            continue;
        if (line.startsWith('End of search list'))
            break;
        if (!line || line.startsWith('#'))
            continue;
        const dir = (0, util_1.norm)(line.replace(/\s+\(framework directory\)$/, ''));
        // Compiler-internal headers (intrinsics, include-fixed) conflict with clangd's own builtin headers.
        if (/\/lib\/(gcc|clang)\//i.test(dir))
            continue;
        if ((0, util_1.isDir)(dir) && !systemIncludes.includes(dir))
            systemIncludes.push(dir);
    }
    return { path: (0, util_1.norm)(exe), kind, target, systemIncludes };
}
/** Resolves a compiler name or path (as found in compile_commands.json) to an absolute path. */
function resolveCompiler(nameOrPath) {
    if (path.isAbsolute(nameOrPath)) {
        if ((0, util_1.isFile)(nameOrPath))
            return (0, util_1.norm)(nameOrPath);
        if ((0, util_1.isFile)(nameOrPath + '.exe'))
            return (0, util_1.norm)(nameOrPath + '.exe');
        return undefined;
    }
    return (0, util_1.which)(nameOrPath);
}
/** Picks a compiler: first from `preferDir` (e.g. Qt bin dir), then from PATH. */
function findDefaultCompiler(preferDir) {
    const exe = process.platform === 'win32' ? '.exe' : '';
    const candidates = [];
    if (preferDir) {
        candidates.push(path.join(preferDir, 'g++' + exe), path.join(preferDir, 'clang++' + exe));
    }
    for (const name of ['g++', 'clang++', 'c++']) {
        const p = (0, util_1.which)(name);
        if (p)
            candidates.push(p);
    }
    for (const c of candidates) {
        if (!(0, util_1.isFile)(c))
            continue;
        const info = probeCompiler(c);
        if (info)
            return info;
    }
    return undefined;
}
//# sourceMappingURL=compiler.js.map