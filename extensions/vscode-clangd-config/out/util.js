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
exports.run = run;
exports.which = which;
exports.norm = norm;
exports.isDir = isDir;
exports.isFile = isFile;
exports.readText = readText;
exports.subdirs = subdirs;
exports.uniq = uniq;
exports.isUnder = isUnder;
exports.tokenize = tokenize;
const cp = __importStar(require("child_process"));
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
/** Synchronously runs an executable (no shell) and captures its output. */
function run(cmd, args, input = '') {
    try {
        const r = cp.spawnSync(cmd, args, {
            input,
            encoding: 'utf8',
            timeout: 8000,
            windowsHide: true
        });
        return { ok: !r.error && r.status === 0, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
    }
    catch {
        return { ok: false, stdout: '', stderr: '' };
    }
}
/** Finds an executable in PATH. */
function which(name) {
    const r = run(process.platform === 'win32' ? 'where' : 'which', [name]);
    if (!r.ok)
        return undefined;
    const first = r.stdout.split(/\r?\n/).map(s => s.trim()).find(Boolean);
    return first ? norm(first) : undefined;
}
/** Absolute path with forward slashes. */
function norm(p) {
    return path.resolve(p).replace(/\\/g, '/');
}
function isDir(p) {
    try {
        return fs.statSync(p).isDirectory();
    }
    catch {
        return false;
    }
}
function isFile(p) {
    try {
        return fs.statSync(p).isFile();
    }
    catch {
        return false;
    }
}
function readText(p) {
    try {
        return fs.readFileSync(p, 'utf8');
    }
    catch {
        return undefined;
    }
}
function subdirs(dir) {
    try {
        return fs
            .readdirSync(dir, { withFileTypes: true })
            .filter(e => e.isDirectory())
            .map(e => path.join(dir, e.name));
    }
    catch {
        return [];
    }
}
function uniq(arr) {
    return Array.from(new Set(arr));
}
/** True if `p` is `dir` itself or lies inside it. */
function isUnder(p, dir) {
    const rel = path.relative(dir, p);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}
/**
 * Splits a command line into arguments. Supports "double" and 'single' quotes.
 * Backslashes are kept literally (Windows paths), except for \" inside strings.
 */
function tokenize(s) {
    const out = [];
    let cur = '';
    let quote = null;
    let has = false;
    for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (c === '\\' && s[i + 1] === '"') {
            cur += '"';
            i++;
            has = true;
            continue;
        }
        if (quote) {
            if (c === quote)
                quote = null;
            else
                cur += c;
            continue;
        }
        if (c === '"' || c === "'") {
            quote = c;
            has = true;
            continue;
        }
        if (/\s/.test(c)) {
            if (has)
                out.push(cur);
            cur = '';
            has = false;
            continue;
        }
        cur += c;
        has = true;
    }
    if (has)
        out.push(cur);
    return out;
}
//# sourceMappingURL=util.js.map