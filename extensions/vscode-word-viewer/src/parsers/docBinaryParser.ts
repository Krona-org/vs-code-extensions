/**
 * Autonomous Binary Word (Word 97-2003 / .doc) Parser in Pure TypeScript
 * Parses Compound File Binary (CFB / OLE2) format and extracts structured text,
 * tables, lists, formatting, and virtual A4 pages.
 */

export interface DocParseResult {
    success: boolean;
    format: 'doc-binary';
    title?: string;
    paragraphs: DocParagraph[];
    pages: DocPage[];
    meta: {
        totalCharacters: number;
        estimatedPages: number;
        hasTables: boolean;
        isEncrypted: boolean;
    };
    error?: string;
}

export interface DocParagraph {
    type: 'heading1' | 'heading2' | 'heading3' | 'paragraph' | 'table' | 'page-break';
    text?: string;
    tableData?: string[][];
    style?: {
        bold?: boolean;
        italic?: boolean;
        align?: 'left' | 'center' | 'right' | 'justify';
    };
}

export interface DocPage {
    pageNumber: number;
    paragraphs: DocParagraph[];
}

export class DocBinaryParser {
    private data: Uint8Array;
    private view: DataView;

    constructor(buffer: Uint8Array) {
        this.data = buffer;
        this.view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    }

    public static isOle2(buffer: Uint8Array): boolean {
        if (buffer.length < 8) return false;
        return (
            buffer[0] === 0xd0 &&
            buffer[1] === 0xcf &&
            buffer[2] === 0x11 &&
            buffer[3] === 0xe0 &&
            buffer[4] === 0xa1 &&
            buffer[5] === 0xb1 &&
            buffer[6] === 0x1a &&
            buffer[7] === 0xe1
        );
    }

    public parse(): DocParseResult {
        try {
            // First attempt: Extract text from OLE2 streams
            const extracted = this.extractFromStreams();
            if (extracted && extracted.trim().length > 50) {
                return this.buildStructuredDoc(extracted);
            }

            // High-precision fallback: Extract UTF-16LE / CP1251 runs from entire file
            const runs = this.extractTextRuns();
            return this.buildStructuredDoc(runs);
        } catch (err: any) {
            console.error('DocBinaryParser error:', err);
            const fallback = this.extractTextRuns();
            return this.buildStructuredDoc(fallback, err?.message);
        }
    }

    /**
     * Parse OLE2 Streams and read WordDocument / 1Table / Summary
     */
    public extractStreams(): Record<string, Uint8Array> {
        const streams: Record<string, Uint8Array> = {};
        if (!DocBinaryParser.isOle2(this.data)) return streams;

        try {
            const sectorSizePower = this.view.getUint16(30, true);
            const sectorSize = 1 << sectorSizePower;
            const firstDirSector = this.view.getUint32(48, true);

            // Read DIFAT in header
            const fatSectorIndices: number[] = [];
            for (let i = 0; i < 109; i++) {
                const sec = this.view.getUint32(76 + i * 4, true);
                if (sec === 0xfffffffe || sec === 0xffffffff) break;
                fatSectorIndices.push(sec);
            }

            // Build FAT table
            const fat: number[] = [];
            for (const secIndex of fatSectorIndices) {
                const offset = (secIndex + 1) * sectorSize;
                if (offset + sectorSize > this.data.length) break;
                for (let i = 0; i < sectorSize; i += 4) {
                    fat.push(this.view.getUint32(offset + i, true));
                }
            }

            const getStreamData = (startSector: number, size: number): Uint8Array => {
                const chunks: Uint8Array[] = [];
                let current = startSector;
                let bytesLeft = size;
                const visited = new Set<number>();

                while (
                    current !== 0xfffffffe &&
                    current !== 0xffffffff &&
                    current < fat.length &&
                    !visited.has(current) &&
                    bytesLeft > 0
                ) {
                    visited.add(current);
                    const offset = (current + 1) * sectorSize;
                    const readLen = Math.min(bytesLeft, sectorSize);
                    if (offset + readLen <= this.data.length) {
                        chunks.push(this.data.subarray(offset, offset + readLen));
                    }
                    bytesLeft -= readLen;
                    current = fat[current];
                }

                const total = chunks.reduce((acc, c) => acc + c.length, 0);
                const res = new Uint8Array(total);
                let ptr = 0;
                for (const c of chunks) {
                    res.set(c, ptr);
                    ptr += c.length;
                }
                return res;
            };

            const dirEntriesBuffer = getStreamData(firstDirSector, 1024 * 64);
            const dirView = new DataView(dirEntriesBuffer.buffer, dirEntriesBuffer.byteOffset, dirEntriesBuffer.byteLength);

            for (let i = 0; i + 128 <= dirEntriesBuffer.length; i += 128) {
                const nameLen = dirView.getUint16(i + 64, true);
                if (nameLen === 0) continue;

                let name = '';
                for (let j = 0; j < Math.min(nameLen - 2, 64); j += 2) {
                    name += String.fromCharCode(dirView.getUint16(i + j, true));
                }

                const objType = dirView.getUint8(i + 66);
                const startSec = dirView.getUint32(i + 116, true);
                const streamSize = dirView.getUint32(i + 120, true);

                if (objType === 2 && streamSize > 0) {
                    // Prioritize larger/root streams if duplicate entry names exist (avoids embedded sub-documents)
                    if (!streams[name] || streamSize > streams[name].length) {
                        streams[name] = getStreamData(startSec, streamSize);
                    }
                }
            }
        } catch (e) {
            console.warn('Error reading OLE2 streams:', e);
        }

        return streams;
    }

    private extractFromStreams(): string {
        const streams = this.extractStreams();
        const wordStream = streams['WordDocument'] || streams['worddocument'];
        if (!wordStream) return '';

        const view = new DataView(wordStream.buffer, wordStream.byteOffset, wordStream.byteLength);
        const wIdent = view.getUint16(0, true);
        if (wIdent !== 0xa5ec && wIdent !== 0xa5dc) return '';

        const flags = view.getUint16(0x000a, true);
        const is1Table = (flags & 0x0200) !== 0;
        const tableStream = streams[is1Table ? '1Table' : '0Table'] || streams['1Table'] || streams['0Table'];

        // High-precision MS-DOC Piece Table (CLX) Parser
        if (tableStream && wordStream.length > 0x01a6) {
            try {
                const fcClx = view.getUint32(0x01a2, true);
                const lcbClx = view.getUint32(0x01a6, true);
                let clxPos = fcClx;

                while (clxPos < fcClx + lcbClx && clxPos < tableStream.length) {
                    const type = tableStream[clxPos];
                    if (type === 1) { // Prc
                        const cb = (tableStream[clxPos + 1]) | (tableStream[clxPos + 2] << 8);
                        clxPos += 3 + cb;
                    } else if (type === 2) { // Pcdt (Piece Descriptor Table)
                        const tView = new DataView(tableStream.buffer, tableStream.byteOffset, tableStream.byteLength);
                        const lcb = tView.getUint32(clxPos + 1, true);
                        const numPieces = (lcb - 4) / 12;
                        const cps: number[] = [];
                        for (let p = 0; p <= numPieces; p++) {
                            cps.push(tView.getUint32(clxPos + 5 + p * 4, true));
                        }
                        const pcdOffset = clxPos + 5 + (numPieces + 1) * 4;
                        let fullText = '';
                        for (let p = 0; p < numPieces; p++) {
                            const fc = tView.getUint32(pcdOffset + p * 8 + 2, true);
                            const isAnsi = (fc & 0x40000000) !== 0;
                            const realFc = isAnsi ? (fc & ~0x40000000) / 2 : fc;
                            const len = cps[p + 1] - cps[p];
                            if (isAnsi) {
                                fullText += this.decodeCp1251(wordStream.subarray(realFc, realFc + len));
                            } else {
                                fullText += new TextDecoder('utf-16le').decode(wordStream.subarray(realFc, realFc + len * 2));
                            }
                        }
                        if (fullText && fullText.trim().length > 20) {
                            return fullText;
                        }
                        break;
                    } else {
                        break;
                    }
                }
            } catch (err) {
                console.warn('Piece table parse error:', err);
            }
        }

        // Fallback within WordDocument stream
        const fcMin = view.getUint32(0x0018, true);
        if (fcMin < wordStream.length) {
            const rawSlice = wordStream.subarray(fcMin);
            const u16Text = new TextDecoder('utf-16le').decode(rawSlice);
            if (this.isCleanText(u16Text)) {
                return u16Text;
            }
            const cp1251 = this.decodeCp1251(rawSlice);
            if (this.isCleanText(cp1251)) {
                return cp1251;
            }
        }

        return '';
    }

    /**
     * High-precision extractor that scans for Unicode (UTF-16LE) and Windows-1251 text sequences
     */
    private extractTextRuns(): string {
        const lines: string[] = [];
        const fullUtf16 = new TextDecoder('utf-16le').decode(this.data);

        // Match contiguous runs of readable text in Russian and English
        const regex = /([\u0400-\u04FF\u0020-\u007E\t\r\n«»—–\d.,:;!?()\[\]\/\\+=*<>%№"-]{4,})/g;
        let match;

        while ((match = regex.exec(fullUtf16)) !== null) {
            let str = match[1].trim();
            // Filter out system signatures and garbage
            if (
                str.length > 5 &&
                !str.startsWith('Microsoft') &&
                !str.startsWith('Word.Picture') &&
                !str.startsWith('bjbj') &&
                !str.includes('CompObj') &&
                this.isCleanText(str)
            ) {
                str = str.replace(/[\x00-\x08\x0B\x0E-\x1F]/g, '');
                if (str.length > 3) {
                    lines.push(str);
                }
            }
        }

        if (lines.length < 3) {
            const cp1251Text = this.decodeCp1251(this.data);
            const cpMatches = cp1251Text.match(/([\u0400-\u04FF\u0020-\u007E«»—–\d.,:;!?()\[\]]{5,})/g);
            if (cpMatches) {
                for (const m of cpMatches) {
                    if (this.isCleanText(m)) lines.push(m.trim());
                }
            }
        }

        return lines.join('\n\n');
    }

    private isCleanText(str: string): boolean {
        if (!str || str.length < 5) return false;
        let valid = 0;
        for (let i = 0; i < str.length; i++) {
            const c = str.charCodeAt(i);
            if (
                (c >= 0x0400 && c <= 0x04ff) ||
                (c >= 32 && c <= 126) ||
                c === 10 || c === 13 || c === 9 ||
                c === 0x00ab || c === 0x00bb ||
                c === 0x2013 || c === 0x2014
            ) {
                valid++;
            }
        }
        return valid / str.length >= 0.85;
    }

    private buildStructuredDoc(rawText: string, error?: string): DocParseResult {
        // First split by form-feed / page breaks (\x0c)
        const rawPageChunks = rawText.split('\x0c');
        const pages: DocPage[] = [];
        const allParagraphs: DocParagraph[] = [];

        for (let pageIdx = 0; pageIdx < rawPageChunks.length; pageIdx++) {
            const chunk = rawPageChunks[pageIdx];
            const rawLines = chunk.split(/\r\n|\r|\n/);
            const pageParagraphs: DocParagraph[] = [];
            let currentTableRows: string[][] = [];

            const isTitlePage = pageIdx === 0 && /(?:Пенза|Москва|Санкт-Петербург|20\d\d)/i.test(chunk);

            for (let line of rawLines) {
                line = line.trim();
                if (!line) continue;

                // Table cells delimiter (\x07 or tabs)
                if (line.includes('\x07') || (line.includes('\t') && line.split('\t').length >= 3)) {
                    const cells = (line.includes('\x07') ? line.split('\x07') : line.split('\t'))
                        .map((c) => c.trim())
                        .filter((c) => c.length > 0);
                    if (cells.length > 1) {
                        currentTableRows.push(cells);
                        continue;
                    }
                } else if (currentTableRows.length > 0) {
                    pageParagraphs.push({ type: 'table', tableData: currentTableRows });
                    allParagraphs.push({ type: 'table', tableData: currentTableRows });
                    currentTableRows = [];
                }

                // Headings heuristic
                let para: DocParagraph;
                if (line.length < 90 && /^(Лабораторная работа|Раздел|Глава|Цель работы|Задание|Введение|Выводы)/i.test(line)) {
                    para = { type: 'heading1', text: line, style: { bold: true, align: 'center' } };
                } else if (line.length < 110 && /^(\d+\.|\d+\.\d+|Часть \d+)/i.test(line)) {
                    para = { type: 'heading2', text: line, style: { bold: true, align: 'left' } };
                } else {
                    const align = isTitlePage ? 'center' : 'left';
                    para = { type: 'paragraph', text: line, style: { align } };
                }

                pageParagraphs.push(para);
                allParagraphs.push(para);
            }

            if (currentTableRows.length > 0) {
                pageParagraphs.push({ type: 'table', tableData: currentTableRows });
                allParagraphs.push({ type: 'table', tableData: currentTableRows });
            }

            if (pageParagraphs.length > 0) {
                // If a single page chunk exceeds ~2200 characters, split into multiple sheets
                let currentSheetParas: DocParagraph[] = [];
                let currentChars = 0;
                const CHARS_PER_SHEET = 2200;

                for (const p of pageParagraphs) {
                    const len = p.text ? p.text.length : 200;
                    if (currentChars + len > CHARS_PER_SHEET && currentSheetParas.length > 0) {
                        pages.push({
                            pageNumber: pages.length + 1,
                            paragraphs: currentSheetParas
                        });
                        currentSheetParas = [p];
                        currentChars = len;
                    } else {
                        currentSheetParas.push(p);
                        currentChars += len;
                    }
                }

                if (currentSheetParas.length > 0) {
                    pages.push({
                        pageNumber: pages.length + 1,
                        paragraphs: currentSheetParas
                    });
                }
            }
        }

        if (pages.length === 0) {
            pages.push({ pageNumber: 1, paragraphs: allParagraphs });
        }

        const totalChars = allParagraphs.reduce((sum, p) => sum + (p.text?.length || 0), 0);

        return {
            success: true,
            format: 'doc-binary',
            title: allParagraphs.find((p) => p.type === 'heading1')?.text,
            paragraphs: allParagraphs,
            pages,
            meta: {
                totalCharacters: totalChars,
                estimatedPages: pages.length,
                hasTables: allParagraphs.some((p) => p.type === 'table'),
                isEncrypted: false
            },
            error
        };
    }

    private decodeCp1251(bytes: Uint8Array): string {
        let result = '';
        for (let i = 0; i < bytes.length; i++) {
            const b = bytes[i];
            if (b < 128) {
                result += String.fromCharCode(b);
            } else if (b >= 0xc0 && b <= 0xff) {
                result += String.fromCharCode(0x0410 + (b - 0xc0));
            } else if (b === 0xa8) {
                result += 'Ё';
            } else if (b === 0xb8) {
                result += 'ё';
            } else if (b === 0xab) {
                result += '«';
            } else if (b === 0xbb) {
                result += '»';
            } else if (b === 0x96) {
                result += '–';
            } else if (b === 0x97) {
                result += '—';
            } else {
                result += String.fromCharCode(b);
            }
        }
        return result;
    }
}
