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
exports.analyzeProject = analyzeProject;
exports.findQt = findQt;
exports.resolveQtModules = resolveQtModules;
exports.qtDefine = qtDefine;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const util_1 = require("./util");
const SRC_RE = /\.(h|hh|hpp|hxx|c|cc|cpp|cxx|ipp|inl)$/i;
const SKIP_DIR_RE = /^(\.git|\.vs|\.vscode|\.cache|node_modules|out|bin|obj)$|build|_autogen$/i;
const MAX_SOURCES = 400;
function collectSources(dir, depth, out) {
    if (out.length >= MAX_SOURCES || depth < 0)
        return;
    let entries;
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    }
    catch {
        return;
    }
    for (const e of entries) {
        if (out.length >= MAX_SOURCES)
            return;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
            if (!SKIP_DIR_RE.test(e.name))
                collectSources(full, depth - 1, out);
        }
        else if (SRC_RE.test(e.name)) {
            out.push(full);
        }
    }
}
function collectBuildFiles(folder) {
    const files = [];
    const addFrom = (dir) => {
        try {
            for (const name of fs.readdirSync(dir)) {
                if (name === 'CMakeLists.txt' || /\.(pro|pri|cmake)$/i.test(name))
                    files.push(path.join(dir, name));
            }
        }
        catch {
            /* ignore */
        }
    };
    // The folder itself plus its non-build subfolders (2 levels)...
    addFrom(folder);
    for (const d1 of (0, util_1.subdirs)(folder)) {
        if (SKIP_DIR_RE.test(path.basename(d1)))
            continue;
        addFrom(d1);
        for (const d2 of (0, util_1.subdirs)(d1))
            if (!SKIP_DIR_RE.test(path.basename(d2)))
                addFrom(d2);
    }
    // ...and parent folders: a header-only folder is often built by a parent project.
    let cur = folder;
    for (let i = 0; i < 3; i++) {
        const parent = path.dirname(cur);
        if (parent === cur)
            break;
        addFrom(parent);
        cur = parent;
    }
    return files;
}
function analyzeProject(folder) {
    const hints = { mentionsQt: false, qtModuleNames: [], qtHeaders: [] };
    const modules = new Set();
    for (const file of collectBuildFiles(folder)) {
        const text = (0, util_1.readText)(file) ?? '';
        if (/\.(pro|pri)$/i.test(file)) {
            for (const m of text.matchAll(/^\s*QT\s*\+?=\s*(.+)$/gm)) {
                hints.mentionsQt = true;
                for (const w of m[1].split(/\s+/))
                    if (/^[a-z]/i.test(w))
                        modules.add(w.toLowerCase());
            }
            const std = text.match(/CONFIG\s*\+?=.*\bc\+\+(\d+)/);
            if (std && !hints.std)
                hints.std = `c++${std[1]}`;
            continue;
        }
        for (const m of text.matchAll(/\bQt([56])?::(\w+)/g)) {
            hints.mentionsQt = true;
            if (m[1])
                hints.qtVersion ??= Number(m[1]);
            modules.add(m[2].toLowerCase());
        }
        for (const m of text.matchAll(/find_package\s*\(\s*Qt([56])?\b([^)]*)\)/gi)) {
            hints.mentionsQt = true;
            if (m[1])
                hints.qtVersion ??= Number(m[1]);
            const comp = m[2].match(/(?:COMPONENTS|REQUIRED)\s+([\s\S]*)/i);
            if (comp) {
                for (const w of comp[1].split(/\s+/)) {
                    if (/^[A-Z][A-Za-z0-9]+$/.test(w) && !/^(REQUIRED|COMPONENTS|CONFIG|QUIET)$/.test(w)) {
                        modules.add(w.toLowerCase());
                    }
                }
            }
        }
        const std = text.match(/CMAKE_CXX_STANDARD\s+(\d+)/) ?? text.match(/cxx_std_(\d+)/);
        if (std && !hints.std)
            hints.std = `c++${std[1]}`;
    }
    const headers = new Set();
    const sources = [];
    collectSources(folder, 6, sources);
    for (const src of sources) {
        const text = (0, util_1.readText)(src) ?? '';
        for (const m of text.matchAll(/#\s*include\s*[<"]((?:Qt\w+\/)?Q[A-Za-z]\w*)(?:\.h)?[>"]/g)) {
            headers.add(m[1]);
        }
    }
    hints.qtModuleNames = Array.from(modules);
    hints.qtHeaders = Array.from(headers);
    if (headers.size > 0)
        hints.mentionsQt = true;
    return hints;
}
function makeInstall(headersDir, extra = {}) {
    if (!(0, util_1.isDir)(path.join(headersDir, 'QtCore')))
        return undefined;
    const modules = (0, util_1.subdirs)(headersDir)
        .map(d => path.basename(d))
        .filter(n => /^Qt[A-Z]/.test(n));
    return { headersDir: (0, util_1.norm)(headersDir), modules, ...extra };
}
function fromQmake(qmake) {
    const r = (0, util_1.run)(qmake, ['-query']);
    if (!r.ok)
        return undefined;
    const q = {};
    for (const line of r.stdout.split(/\r?\n/)) {
        const i = line.indexOf(':');
        if (i > 0)
            q[line.slice(0, i)] = line.slice(i + 1).trim();
    }
    if (!q.QT_INSTALL_HEADERS)
        return undefined;
    let mkspecDir;
    const spec = q.QMAKE_XSPEC || q.QMAKE_SPEC;
    if (q.QT_INSTALL_ARCHDATA && spec) {
        const p = path.join(q.QT_INSTALL_ARCHDATA, 'mkspecs', spec);
        if ((0, util_1.isDir)(p))
            mkspecDir = (0, util_1.norm)(p);
    }
    return makeInstall(q.QT_INSTALL_HEADERS, {
        version: q.QT_VERSION ? parseInt(q.QT_VERSION, 10) : undefined,
        mkspecDir,
        binDir: q.QT_INSTALL_BINS ? (0, util_1.norm)(q.QT_INSTALL_BINS) : undefined
    });
}
function findQt(version) {
    const names = version === 6 ? ['qmake6', 'qmake'] : version === 5 ? ['qmake', 'qmake-qt5', 'qmake5'] : ['qmake', 'qmake6'];
    for (const n of names) {
        const exe = (0, util_1.which)(n);
        if (!exe)
            continue;
        const qt = fromQmake(exe);
        if (qt && (!version || qt.version === version))
            return qt;
    }
    // Fallback: next to the compiler (MSYS2) or official installer layout C:/Qt/<ver>/<kit>.
    const roots = [];
    const gxx = (0, util_1.which)('g++') ?? (0, util_1.which)('clang++');
    if (gxx) {
        const prefix = path.dirname(path.dirname(gxx));
        roots.push(path.join(prefix, 'include'), path.join(prefix, 'include', 'qt6'), path.join(prefix, 'include', 'qt5'));
    }
    for (const ver of (0, util_1.subdirs)('C:/Qt'))
        for (const kit of (0, util_1.subdirs)(ver))
            roots.push(path.join(kit, 'include'));
    for (const r of roots) {
        const qt = makeInstall(r);
        if (qt)
            return qt;
    }
    return undefined;
}
/* ------------------------------------------------------------------ */
/*  Module resolution                                                 */
/* ------------------------------------------------------------------ */
const MODULE_DEPS = {
    QtGui: ['QtCore'],
    QtWidgets: ['QtGui'],
    QtPrintSupport: ['QtWidgets'],
    QtSvg: ['QtGui'],
    QtQml: ['QtCore', 'QtNetwork'],
    QtQuick: ['QtGui', 'QtQml', 'QtQmlModels'],
    QtQuickWidgets: ['QtQuick', 'QtWidgets'],
    QtOpenGL: ['QtGui'],
    QtMultimediaWidgets: ['QtMultimedia', 'QtWidgets']
};
const MODULE_ORDER = ['QtCore', 'QtGui', 'QtWidgets'];
/** Returns module dir names ("QtCore", "QtWidgets", ...) used by the project. */
function resolveQtModules(hints, qt) {
    const available = new Set(qt.modules);
    const byLower = new Map(qt.modules.map(m => [m.toLowerCase(), m]));
    const result = new Set();
    for (const name of hints.qtModuleNames) {
        const m = byLower.get('qt' + name);
        if (m)
            result.add(m);
    }
    for (const h of hints.qtHeaders) {
        if (h.includes('/')) {
            const mod = h.split('/')[0];
            if (available.has(mod))
                result.add(mod);
            continue;
        }
        const mod = qt.modules.find(m => (0, util_1.isFile)(path.join(qt.headersDir, m, h)));
        if (mod)
            result.add(mod);
    }
    if (result.size === 0 && !hints.mentionsQt)
        return [];
    result.add('QtCore');
    // Add transitive dependencies.
    const queue = Array.from(result);
    while (queue.length) {
        for (const dep of MODULE_DEPS[queue.pop()] ?? []) {
            if (available.has(dep) && !result.has(dep)) {
                result.add(dep);
                queue.push(dep);
            }
        }
    }
    return Array.from(result).sort((a, b) => {
        const ia = MODULE_ORDER.indexOf(a);
        const ib = MODULE_ORDER.indexOf(b);
        if (ia !== -1 || ib !== -1)
            return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        return a.localeCompare(b);
    });
}
/** "QtPrintSupport" -> "-DQT_PRINTSUPPORT_LIB" */
function qtDefine(module) {
    return `-DQT_${module.replace(/^Qt/, '').toUpperCase()}_LIB`;
}
//# sourceMappingURL=qt.js.map