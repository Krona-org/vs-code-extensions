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
exports.findCompileDb = findCompileDb;
exports.extractFlags = extractFlags;
const path = __importStar(require("path"));
const util_1 = require("./util");
const BUILD_DIR_RE = /build|^out$|^_?cmake/i;
const SKIP_DIR_RE = /^(\.git|\.vs|\.vscode|\.cache|node_modules)$/i;
function loadEntries(dbDir) {
    try {
        const data = JSON.parse((0, util_1.readText)(path.join(dbDir, 'compile_commands.json')) ?? '[]');
        return Array.isArray(data) ? data : [];
    }
    catch {
        return [];
    }
}
/**
 * Searches for compile_commands.json:
 *  - inside the folder and its build dirs;
 *  - in parent folders (up to 3 levels) and their sub-projects, but only if
 *    that database actually compiles or includes files from this folder.
 */
function findCompileDb(folder) {
    const found = [];
    const seen = new Set();
    const scan = (base, depth, level) => {
        const key = (0, util_1.norm)(base).toLowerCase();
        if (seen.has(key))
            return;
        seen.add(key);
        if ((0, util_1.isFile)(path.join(base, 'compile_commands.json')))
            found.push({ dir: base, level });
        if (depth === 0)
            return;
        for (const child of (0, util_1.subdirs)(base)) {
            if (BUILD_DIR_RE.test(path.basename(child)))
                scan(child, depth - 1, level);
        }
    };
    let cur = folder;
    for (let level = 0; level <= 3; level++) {
        scan(cur, 2, level);
        if (level > 0) {
            for (const child of (0, util_1.subdirs)(cur)) {
                if (!SKIP_DIR_RE.test(path.basename(child)))
                    scan(child, 2, level);
            }
        }
        const parent = path.dirname(cur);
        if (parent === cur)
            break;
        cur = parent;
    }
    const folderKey = (0, util_1.norm)(folder).toLowerCase();
    let best;
    for (const f of found) {
        const entries = loadEntries(f.dir);
        if (entries.length === 0)
            continue;
        const compilesHere = entries.some(e => (0, util_1.isUnder)(path.resolve(e.directory, e.file), folder));
        const raw = ((0, util_1.readText)(path.join(f.dir, 'compile_commands.json')) ?? '')
            .replace(/\\\\/g, '/')
            .toLowerCase();
        const referencesHere = raw.includes(folderKey);
        const score = compilesHere ? 3 : referencesHere ? 2 : 1;
        // A database of some unrelated neighbour project must not be picked.
        if (f.level > 0 && score < 2)
            continue;
        if (!best || score > best.score)
            best = { db: { dir: (0, util_1.norm)(f.dir), entries }, score };
    }
    return best?.db;
}
function entryArgs(e) {
    const args = e.arguments ?? (0, util_1.tokenize)(e.command ?? '');
    const out = [];
    for (const a of args) {
        if (a.startsWith('@')) {
            const text = (0, util_1.readText)(path.resolve(e.directory, a.slice(1)));
            if (text !== undefined) {
                out.push(...(0, util_1.tokenize)(text));
                continue;
            }
        }
        out.push(a);
    }
    return out;
}
/** Collects defines and include paths used to compile files of this folder (or of the whole db). */
function extractFlags(db, folder) {
    const under = db.entries.filter(e => (0, util_1.isUnder)(path.resolve(e.directory, e.file), folder));
    const selected = (under.length > 0 ? under : db.entries).slice(0, 300);
    const defines = new Map();
    const includes = [];
    const systemIncludes = [];
    let compiler;
    let std;
    for (const e of selected) {
        const args = entryArgs(e);
        if (!compiler && args.length > 0)
            compiler = args[0];
        const addPath = (list, v) => {
            if (!v)
                return;
            const p = (0, util_1.norm)(path.resolve(e.directory, v));
            if (!list.includes(p))
                list.push(p);
        };
        for (let i = 1; i < args.length; i++) {
            const a = args[i];
            const value = (prefix) => (a === prefix ? args[++i] : a.slice(prefix.length));
            if (a.startsWith('-D') || a.startsWith('/D')) {
                const v = value(a.slice(0, 2));
                if (v) {
                    const name = v.split('=')[0];
                    if (!defines.has(name))
                        defines.set(name, '-D' + v);
                }
            }
            else if (a.startsWith('-isystem')) {
                addPath(systemIncludes, value('-isystem'));
            }
            else if (a.startsWith('-iquote')) {
                addPath(includes, value('-iquote'));
            }
            else if (a.startsWith('-I') || a.startsWith('/I')) {
                addPath(includes, value(a.slice(0, 2)));
            }
            else if (a.startsWith('-std=')) {
                std = a.slice(5);
            }
            else if (a.startsWith('/std:')) {
                std = a.slice(5);
            }
        }
    }
    return { compiler, defines: Array.from(defines.values()), includes, systemIncludes, std };
}
//# sourceMappingURL=compileDb.js.map