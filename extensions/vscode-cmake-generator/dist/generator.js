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
exports.CMakeGenerator = void 0;
const path = __importStar(require("path"));
class CMakeGenerator {
    static MARKER_PACKAGES_BEGIN = '# >>> AUTO-GENERATED PACKAGES >>>';
    static MARKER_PACKAGES_END = '# <<< AUTO-GENERATED PACKAGES <<<';
    static MARKER_PROTOBUF_BEGIN = '# >>> AUTO-GENERATED PROTOBUF >>>';
    static MARKER_PROTOBUF_END = '# <<< AUTO-GENERATED PROTOBUF <<<';
    static MARKER_SOURCES_BEGIN = '# >>> AUTO-GENERATED SOURCES >>>';
    static MARKER_SOURCES_END = '# <<< AUTO-GENERATED SOURCES <<<';
    static MARKER_INCLUDES_BEGIN = '# >>> AUTO-GENERATED INCLUDES >>>';
    static MARKER_INCLUDES_END = '# <<< AUTO-GENERATED INCLUDES <<<';
    static MARKER_DEFINES_BEGIN = '# >>> AUTO-GENERATED DEFINES >>>';
    static MARKER_DEFINES_END = '# <<< AUTO-GENERATED DEFINES <<<';
    static MARKER_LIBRARIES_BEGIN = '# >>> AUTO-GENERATED LIBRARIES >>>';
    static MARKER_LIBRARIES_END = '# <<< AUTO-GENERATED LIBRARIES <<<';
    static MARKER_EXTRA_TARGETS_BEGIN = '# >>> AUTO-GENERATED EXTRA TARGETS >>>';
    static MARKER_EXTRA_TARGETS_END = '# <<< AUTO-GENERATED EXTRA TARGETS <<<';
    static MARKER_DEPLOY_BEGIN = '# >>> AUTO-GENERATED DEPLOY >>>';
    static MARKER_DEPLOY_END = '# <<< AUTO-GENERATED DEPLOY <<<';
    static WIN_FILE_REGEX = /(?:^|[/_-])(?:win|win32|windows|msvc|mingw)\.(?:c|cpp|cc|cxx|h|hpp|hh|hxx)$/i;
    static LINUX_FILE_REGEX = /(?:^|[/_-])(?:linux|unix|posix|x11)\.(?:c|cpp|cc|cxx|h|hpp|hh|hxx)$/i;
    static MAC_FILE_REGEX = /(?:(?:^|[/_-])(?:mac|macos|darwin|osx|cocoa)\.(?:c|cpp|cc|cxx|mm|h|hpp|hh|hxx)|\.mm)$/i;
    /**
     * Generates a complete, modern CMakeLists.txt content from scratch
     */
    generateFull(scan, options) {
        const lines = [];
        // Header
        lines.push(`cmake_minimum_required(VERSION ${options.cmakeVersion})`);
        lines.push(`project(${options.projectName} LANGUAGES CXX C)`);
        lines.push('');
        // C++ Standard
        lines.push('# --- C++ Standard ---');
        lines.push(`set(CMAKE_CXX_STANDARD ${options.cppStandard})`);
        lines.push('set(CMAKE_CXX_STANDARD_REQUIRED ON)');
        lines.push('set(CMAKE_CXX_EXTENSIONS OFF)');
        lines.push('set(CMAKE_EXPORT_COMPILE_COMMANDS ON)');
        lines.push('');
        // Check if Qt is used
        const hasQt = this.hasQtPackage(scan.detectedPackages);
        const hasQtGui = this.hasQtGuiOrWidgets(scan.detectedPackages);
        if (hasQt) {
            lines.push('# --- Qt Automatic Tools ---');
            lines.push('set(CMAKE_AUTOMOC ON)');
            lines.push('set(CMAKE_AUTOUIC ON)');
            lines.push('set(CMAKE_AUTORCC ON)');
            const uiDirs = this.getUniqueUiDirectories(scan.uiFiles);
            if (uiDirs.length > 0) {
                lines.push('set(CMAKE_AUTOUIC_SEARCH_PATHS');
                lines.push('    "${CMAKE_CURRENT_SOURCE_DIR}"');
                for (const dir of uiDirs) {
                    lines.push(`    "\${CMAKE_CURRENT_SOURCE_DIR}/${dir}"`);
                }
                lines.push(')');
            }
            lines.push('');
        }
        // Packages block
        lines.push(this.renderPackagesSection(scan.detectedPackages));
        lines.push('');
        // Protobuf static library target block
        if (scan.protoFiles.length > 0) {
            lines.push(this.renderProtobufSection(scan));
            lines.push('');
        }
        // Target creation
        const isMultiTarget = options.targetType === 'executable' &&
            options.multiMainMode === 'multi_target' &&
            scan.mainFiles.length > 1;
        lines.push('# --- Target Definition ---');
        if (isMultiTarget) {
            lines.push('add_library(${PROJECT_NAME}_core STATIC)');
            lines.push('add_executable(${PROJECT_NAME})');
        }
        else if (options.targetType === 'executable') {
            lines.push('add_executable(${PROJECT_NAME})');
        }
        else if (options.targetType === 'shared_library') {
            lines.push('add_library(${PROJECT_NAME} SHARED)');
        }
        else {
            lines.push('add_library(${PROJECT_NAME} STATIC)');
        }
        // Hide black console window in Release builds on Windows for Qt GUI executables
        if (options.targetType === 'executable' && hasQtGui) {
            lines.push('set_target_properties(${PROJECT_NAME} PROPERTIES WIN32_EXECUTABLE $<CONFIG:Release>)');
        }
        lines.push('');
        // Sources block
        lines.push(this.renderSourcesSection(scan, options.multiMainMode, options.primaryMainFile));
        lines.push('');
        // Include directories block
        lines.push(this.renderIncludesSection(scan, isMultiTarget));
        lines.push('');
        // QMake DEFINES block (if .pro defines were imported or marker maintenance is needed)
        if (scan.qmakeDefines.length > 0) {
            lines.push(this.renderDefinesSection(scan, isMultiTarget));
            lines.push('');
        }
        // Link libraries block
        lines.push(this.renderLibrariesSection(scan, isMultiTarget));
        lines.push('');
        // Extra executable targets when multi-target mode is enabled
        if (isMultiTarget) {
            lines.push(this.renderExtraTargetsSection(scan, options.primaryMainFile));
            lines.push('');
        }
        // Windows Deployment block (windeployqt)
        if (options.targetType === 'executable' && hasQt && options.generateWindowsDeploy) {
            lines.push(this.renderWindowsDeploySection(scan.detectedPackages));
            lines.push('');
        }
        return lines.join('\n');
    }
    /**
     * Checks if the CMakeLists.txt contains our auto-generation markers
     */
    hasMarkers(content) {
        return (content.includes(CMakeGenerator.MARKER_SOURCES_BEGIN) ||
            content.includes(CMakeGenerator.MARKER_PACKAGES_BEGIN) ||
            content.includes(CMakeGenerator.MARKER_PROTOBUF_BEGIN) ||
            content.includes(CMakeGenerator.MARKER_INCLUDES_BEGIN) ||
            content.includes(CMakeGenerator.MARKER_DEFINES_BEGIN) ||
            content.includes(CMakeGenerator.MARKER_LIBRARIES_BEGIN) ||
            content.includes(CMakeGenerator.MARKER_EXTRA_TARGETS_BEGIN) ||
            content.includes(CMakeGenerator.MARKER_DEPLOY_BEGIN));
    }
    /**
     * Updates only marked sections of an existing CMakeLists.txt
     */
    updateContent(existingContent, scan) {
        let result = existingContent;
        const isMultiTarget = result.includes('add_library(${PROJECT_NAME}_core') ||
            result.includes(CMakeGenerator.MARKER_EXTRA_TARGETS_BEGIN);
        const inferredPrimaryMain = this.inferPrimaryMainFromContent(result, scan);
        const multiMainMode = isMultiTarget
            ? 'multi_target'
            : inferredPrimaryMain
                ? 'single_primary'
                : 'include_all';
        // 0. Update CMAKE_AUTOUIC_SEARCH_PATHS if present in the document
        const uiDirs = this.getUniqueUiDirectories(scan.uiFiles);
        if (result.includes('CMAKE_AUTOUIC_SEARCH_PATHS') && uiDirs.length > 0) {
            const uicPathsBlock = [
                'set(CMAKE_AUTOUIC_SEARCH_PATHS',
                '    "${CMAKE_CURRENT_SOURCE_DIR}"',
                ...uiDirs.map((dir) => `    "\${CMAKE_CURRENT_SOURCE_DIR}/${dir}"`),
                ')'
            ].join('\n');
            result = result.replace(/set\(CMAKE_AUTOUIC_SEARCH_PATHS[\s\S]*?\)/, uicPathsBlock);
        }
        // 1. Update Packages
        result = this.replaceBlock(result, CMakeGenerator.MARKER_PACKAGES_BEGIN, CMakeGenerator.MARKER_PACKAGES_END, this.renderPackagesSection(scan.detectedPackages));
        // 2. Update Protobuf
        if (result.includes(CMakeGenerator.MARKER_PROTOBUF_BEGIN)) {
            result = this.replaceBlock(result, CMakeGenerator.MARKER_PROTOBUF_BEGIN, CMakeGenerator.MARKER_PROTOBUF_END, this.renderProtobufSection(scan));
        }
        // 3. Update Sources
        result = this.replaceBlock(result, CMakeGenerator.MARKER_SOURCES_BEGIN, CMakeGenerator.MARKER_SOURCES_END, this.renderSourcesSection(scan, multiMainMode, inferredPrimaryMain));
        // 4. Update Includes
        result = this.replaceBlock(result, CMakeGenerator.MARKER_INCLUDES_BEGIN, CMakeGenerator.MARKER_INCLUDES_END, this.renderIncludesSection(scan, isMultiTarget));
        // 5. Update Defines
        if (result.includes(CMakeGenerator.MARKER_DEFINES_BEGIN)) {
            result = this.replaceBlock(result, CMakeGenerator.MARKER_DEFINES_BEGIN, CMakeGenerator.MARKER_DEFINES_END, this.renderDefinesSection(scan, isMultiTarget));
        }
        // 6. Update Libraries
        result = this.replaceBlock(result, CMakeGenerator.MARKER_LIBRARIES_BEGIN, CMakeGenerator.MARKER_LIBRARIES_END, this.renderLibrariesSection(scan, isMultiTarget));
        // 7. Update Extra Targets
        if (result.includes(CMakeGenerator.MARKER_EXTRA_TARGETS_BEGIN)) {
            result = this.replaceBlock(result, CMakeGenerator.MARKER_EXTRA_TARGETS_BEGIN, CMakeGenerator.MARKER_EXTRA_TARGETS_END, this.renderExtraTargetsSection(scan, inferredPrimaryMain));
        }
        // 8. Update Windows Deploy
        if (result.includes(CMakeGenerator.MARKER_DEPLOY_BEGIN)) {
            result = this.replaceBlock(result, CMakeGenerator.MARKER_DEPLOY_BEGIN, CMakeGenerator.MARKER_DEPLOY_END, this.renderWindowsDeploySection(scan.detectedPackages));
        }
        return result;
    }
    /**
     * Appends auto-generated blocks if markers are not present in an existing file
     */
    appendAutoBlocks(existingContent, scan, generateWindowsDeploy = true) {
        const lines = [
            existingContent.trimEnd(),
            '',
            '# ============================================================================== ',
            '# The sections below were appended by VS Code CMake Generator.',
            '# Use "CMake: Update CMakeLists.txt" from context menu to refresh file lists.',
            '# ============================================================================== ',
            ''
        ];
        const hasQt = this.hasQtPackage(scan.detectedPackages);
        if (hasQt && !existingContent.includes('CMAKE_AUTOMOC')) {
            lines.push('# --- Qt Automatic Tools ---');
            lines.push('set(CMAKE_AUTOMOC ON)');
            lines.push('set(CMAKE_AUTOUIC ON)');
            lines.push('set(CMAKE_AUTORCC ON)');
            lines.push('');
        }
        lines.push(this.renderPackagesSection(scan.detectedPackages), '');
        if (scan.protoFiles.length > 0) {
            lines.push(this.renderProtobufSection(scan), '');
        }
        lines.push(this.renderSourcesSection(scan), '', this.renderIncludesSection(scan, false), '');
        if (scan.qmakeDefines.length > 0) {
            lines.push(this.renderDefinesSection(scan, false), '');
        }
        lines.push(this.renderLibrariesSection(scan, false), '');
        if (hasQt && generateWindowsDeploy && existingContent.includes('add_executable')) {
            lines.push(this.renderWindowsDeploySection(scan.detectedPackages), '');
        }
        return lines.join('\n');
    }
    inferPrimaryMainFromContent(existingContent, scan) {
        if (scan.mainFiles.length <= 1) {
            return scan.mainFiles[0];
        }
        const match = existingContent.match(/#\s*Primary entry point:\s*(.+)/);
        if (match && match[1]) {
            const candidate = match[1].trim();
            if (scan.mainFiles.includes(candidate)) {
                return candidate;
            }
        }
        return scan.mainFiles[0];
    }
    hasQtPackage(packages) {
        return packages.some((pkg) => pkg.name === 'Qt' || pkg.name === 'Qt5' || pkg.name === 'Qt6');
    }
    hasQtGuiOrWidgets(packages) {
        return packages.some((pkg) => (pkg.name === 'Qt' || pkg.name === 'Qt5' || pkg.name === 'Qt6') &&
            (pkg.components.includes('Widgets') ||
                pkg.components.includes('Quick') ||
                pkg.components.includes('Gui')));
    }
    getQtTargetPrefix(packages) {
        const qtPkg = packages.find((pkg) => pkg.name === 'Qt' || pkg.name === 'Qt5' || pkg.name === 'Qt6');
        if (!qtPkg || qtPkg.name === 'Qt') {
            return 'Qt${QT_VERSION_MAJOR}';
        }
        return qtPkg.name;
    }
    replaceBlock(text, beginMarker, endMarker, replacementBlock) {
        const beginIdx = text.indexOf(beginMarker);
        const endIdx = text.indexOf(endMarker);
        if (beginIdx === -1 || endIdx === -1 || endIdx <= beginIdx) {
            return text;
        }
        const endTagLength = endMarker.length;
        const before = text.substring(0, beginIdx);
        const after = text.substring(endIdx + endTagLength);
        return before + replacementBlock + after;
    }
    quoteIfNeeded(filePath) {
        return /\s/.test(filePath) ? `"${filePath}"` : filePath;
    }
    classifyPlatformFile(filePath) {
        if (filePath.toLowerCase().endsWith('.rc') || CMakeGenerator.WIN_FILE_REGEX.test(filePath)) {
            return 'win';
        }
        if (CMakeGenerator.LINUX_FILE_REGEX.test(filePath)) {
            return 'linux';
        }
        if (CMakeGenerator.MAC_FILE_REGEX.test(filePath)) {
            return 'mac';
        }
        return 'common';
    }
    renderPackagesSection(packages) {
        const lines = [];
        lines.push(CMakeGenerator.MARKER_PACKAGES_BEGIN);
        lines.push('# Do not edit between markers; automatically refreshed on update.');
        if (packages.length === 0) {
            lines.push('# No external packages detected via #include scan.');
        }
        else {
            for (const pkg of packages) {
                if (pkg.findCommands && pkg.findCommands.length > 0) {
                    lines.push(...pkg.findCommands);
                }
                else if (pkg.components.length > 0) {
                    lines.push(`find_package(${pkg.name} REQUIRED COMPONENTS ${pkg.components.join(' ')})`);
                }
                else {
                    lines.push(`find_package(${pkg.name} REQUIRED)`);
                }
            }
        }
        lines.push(CMakeGenerator.MARKER_PACKAGES_END);
        return lines.join('\n');
    }
    renderProtobufSection(scan) {
        const lines = [];
        lines.push(CMakeGenerator.MARKER_PROTOBUF_BEGIN);
        lines.push('# Do not edit between markers; automatically refreshed on update.');
        if (scan.protoFiles.length === 0) {
            lines.push('# No .proto files detected.');
        }
        else {
            lines.push('set(PROTO_FILES');
            for (const proto of scan.protoFiles) {
                lines.push(`    ${this.quoteIfNeeded(proto)}`);
            }
            lines.push(')');
            lines.push('protobuf_generate_cpp(PROTO_SRCS PROTO_HDRS ${PROTO_FILES})');
            lines.push('add_library(${PROJECT_NAME}_proto STATIC ${PROTO_SRCS} ${PROTO_HDRS})');
            lines.push('target_link_libraries(${PROJECT_NAME}_proto PUBLIC protobuf::libprotobuf)');
            lines.push('target_include_directories(${PROJECT_NAME}_proto PUBLIC "${CMAKE_CURRENT_BINARY_DIR}")');
        }
        lines.push(CMakeGenerator.MARKER_PROTOBUF_END);
        return lines.join('\n');
    }
    renderSourcesSection(scan, multiMainMode = 'include_all', primaryMainFile) {
        const lines = [];
        lines.push(CMakeGenerator.MARKER_SOURCES_BEGIN);
        lines.push('# Do not edit between markers; automatically refreshed on update.');
        const chosenMain = primaryMainFile || scan.mainFiles[0];
        if (scan.mainFiles.length > 1 && chosenMain) {
            lines.push(`# Primary entry point: ${chosenMain}`);
        }
        const mainSet = new Set(scan.mainFiles);
        const isMultiTarget = multiMainMode === 'multi_target' && scan.mainFiles.length > 1;
        const isSinglePrimary = multiMainMode === 'single_primary' && scan.mainFiles.length > 1;
        // Filter sources according to multi-main strategy
        const filteredSources = scan.sources.filter((src) => {
            if (!mainSet.has(src)) {
                return true;
            }
            if (isMultiTarget) {
                return false; // In multi_target mode, all main files are attached to executables, not _core
            }
            if (isSinglePrimary) {
                return src === chosenMain;
            }
            return true;
        });
        const targetName = isMultiTarget ? '${PROJECT_NAME}_core' : '${PROJECT_NAME}';
        const allCandidateFiles = [
            ...filteredSources,
            ...scan.headers,
            ...scan.uiFiles,
            ...scan.qrcFiles
        ];
        const commonFiles = [];
        const winFiles = [];
        const linuxFiles = [];
        const macFiles = [];
        for (const file of allCandidateFiles) {
            const platform = this.classifyPlatformFile(file);
            if (platform === 'win') {
                winFiles.push(file);
            }
            else if (platform === 'linux') {
                linuxFiles.push(file);
            }
            else if (platform === 'mac') {
                macFiles.push(file);
            }
            else {
                commonFiles.push(file);
            }
        }
        // Core / Common sources
        lines.push(`target_sources(${targetName} PRIVATE`);
        if (commonFiles.length === 0) {
            lines.push('    # No common source files detected');
        }
        else {
            for (const file of commonFiles) {
                lines.push(`    ${this.quoteIfNeeded(file)}`);
            }
        }
        lines.push(')');
        // In multi_target mode, attach the primary main file and .rc resources to ${PROJECT_NAME}
        if (isMultiTarget && chosenMain) {
            lines.push(`target_sources(\${PROJECT_NAME} PRIVATE ${this.quoteIfNeeded(chosenMain)})`);
        }
        // Platform-specific Windows files (*_win.cpp + .rc resources)
        if (winFiles.length > 0 || scan.rcFiles.length > 0) {
            lines.push('if(WIN32)');
            if (winFiles.length > 0) {
                lines.push(`    target_sources(${targetName} PRIVATE`);
                for (const f of winFiles) {
                    lines.push(`        ${this.quoteIfNeeded(f)}`);
                }
                lines.push('    )');
            }
            if (scan.rcFiles.length > 0) {
                lines.push('    target_sources(${PROJECT_NAME} PRIVATE');
                for (const rc of scan.rcFiles) {
                    lines.push(`        ${this.quoteIfNeeded(rc)}`);
                }
                lines.push('    )');
            }
            lines.push('endif()');
        }
        // Platform-specific Linux/Unix files (*_linux.cpp, *_unix.cpp)
        if (linuxFiles.length > 0) {
            lines.push('if(UNIX AND NOT APPLE)');
            lines.push(`    target_sources(${targetName} PRIVATE`);
            for (const f of linuxFiles) {
                lines.push(`        ${this.quoteIfNeeded(f)}`);
            }
            lines.push('    )');
            lines.push('endif()');
        }
        // Platform-specific macOS files (*_mac.cpp, *.mm)
        if (macFiles.length > 0) {
            lines.push('if(APPLE)');
            lines.push(`    target_sources(${targetName} PRIVATE`);
            for (const f of macFiles) {
                lines.push(`        ${this.quoteIfNeeded(f)}`);
            }
            lines.push('    )');
            lines.push('endif()');
        }
        lines.push(CMakeGenerator.MARKER_SOURCES_END);
        return lines.join('\n');
    }
    renderIncludesSection(scan, isMultiTarget = false) {
        const lines = [];
        lines.push(CMakeGenerator.MARKER_INCLUDES_BEGIN);
        lines.push('# Do not edit between markers; automatically refreshed on update.');
        const targetName = isMultiTarget ? '${PROJECT_NAME}_core' : '${PROJECT_NAME}';
        const visibility = isMultiTarget ? 'PUBLIC' : 'PRIVATE';
        if (scan.includeDirs.length === 0) {
            lines.push(`target_include_directories(${targetName} ${visibility} "\${CMAKE_CURRENT_SOURCE_DIR}")`);
        }
        else {
            lines.push(`target_include_directories(${targetName} ${visibility}`);
            if (!scan.includeDirs.includes('.') && !scan.includeDirs.includes('')) {
                lines.push('    "${CMAKE_CURRENT_SOURCE_DIR}"');
            }
            for (const dir of scan.includeDirs) {
                if (dir === '.' || dir === '') {
                    lines.push('    "${CMAKE_CURRENT_SOURCE_DIR}"');
                }
                else {
                    lines.push(`    "\${CMAKE_CURRENT_SOURCE_DIR}/${dir}"`);
                }
            }
            lines.push(')');
        }
        if (scan.uiFiles.length > 0) {
            const uiDirs = this.getUniqueUiDirectories(scan.uiFiles);
            if (uiDirs.length > 0) {
                lines.push(`set_property(TARGET ${targetName} PROPERTY AUTOUIC_SEARCH_PATHS`);
                lines.push('    "${CMAKE_CURRENT_SOURCE_DIR}"');
                for (const dir of uiDirs) {
                    lines.push(`    "\${CMAKE_CURRENT_SOURCE_DIR}/${dir}"`);
                }
                lines.push(')');
            }
        }
        lines.push(CMakeGenerator.MARKER_INCLUDES_END);
        return lines.join('\n');
    }
    renderDefinesSection(scan, isMultiTarget = false) {
        const lines = [];
        lines.push(CMakeGenerator.MARKER_DEFINES_BEGIN);
        lines.push('# Imported from legacy qmake (.pro) configuration.');
        const targetName = isMultiTarget ? '${PROJECT_NAME}_core' : '${PROJECT_NAME}';
        const visibility = isMultiTarget ? 'PUBLIC' : 'PRIVATE';
        if (scan.qmakeDefines.length === 0) {
            lines.push('# No DEFINES detected.');
        }
        else {
            lines.push(`target_compile_definitions(${targetName} ${visibility}`);
            for (const def of scan.qmakeDefines) {
                lines.push(`    ${def}`);
            }
            lines.push(')');
        }
        lines.push(CMakeGenerator.MARKER_DEFINES_END);
        return lines.join('\n');
    }
    renderLibrariesSection(scan, isMultiTarget = false) {
        const lines = [];
        lines.push(CMakeGenerator.MARKER_LIBRARIES_BEGIN);
        lines.push('# Do not edit between markers; automatically refreshed on update.');
        const targetName = isMultiTarget ? '${PROJECT_NAME}_core' : '${PROJECT_NAME}';
        const visibility = isMultiTarget ? 'PUBLIC' : 'PRIVATE';
        const allTargets = [];
        if (scan.protoFiles.length > 0) {
            allTargets.push('${PROJECT_NAME}_proto');
        }
        for (const pkg of scan.detectedPackages) {
            allTargets.push(...pkg.linkTargets);
        }
        if (scan.qmakeLibs && scan.qmakeLibs.length > 0) {
            for (const lib of scan.qmakeLibs) {
                if (!allTargets.includes(lib)) {
                    allTargets.push(lib);
                }
            }
        }
        if (scan.qmakeLibDirs && scan.qmakeLibDirs.length > 0) {
            lines.push(`target_link_directories(${targetName} ${visibility}`);
            for (const dir of scan.qmakeLibDirs) {
                lines.push(`    "${dir}"`);
            }
            lines.push(')');
        }
        if (allTargets.length === 0) {
            lines.push('# No external libraries detected to link.');
        }
        else {
            lines.push(`target_link_libraries(${targetName} ${visibility}`);
            for (const target of allTargets) {
                lines.push(`    ${target}`);
            }
            lines.push(')');
        }
        if (isMultiTarget) {
            lines.push('target_link_libraries(${PROJECT_NAME} PRIVATE ${PROJECT_NAME}_core)');
        }
        if (scan.win32SystemLibs.length > 0) {
            lines.push('if(WIN32)');
            lines.push(`    target_link_libraries(${targetName} ${visibility}`);
            for (const winLib of scan.win32SystemLibs) {
                lines.push(`        ${winLib}`);
            }
            lines.push('    )');
            lines.push('endif()');
        }
        lines.push(CMakeGenerator.MARKER_LIBRARIES_END);
        return lines.join('\n');
    }
    /**
     * Renders additional executable / test targets when multiple main() files exist
     */
    renderExtraTargetsSection(scan, primaryMainFile) {
        const lines = [];
        lines.push(CMakeGenerator.MARKER_EXTRA_TARGETS_BEGIN);
        lines.push('# Additional entry points linked against ${PROJECT_NAME}_core');
        const chosenMain = primaryMainFile || scan.mainFiles[0];
        const extraMains = scan.mainFiles.filter((m) => m !== chosenMain);
        const hasTestTargets = extraMains.some((m) => /test/i.test(m));
        if (hasTestTargets) {
            lines.push('enable_testing()');
        }
        const usedNames = new Set();
        for (const mainFile of extraMains) {
            const stem = path
                .basename(mainFile, path.extname(mainFile))
                .replace(/[^a-zA-Z0-9_-]/g, '_');
            let exeName = stem === 'main' ? path.basename(path.dirname(mainFile)) : stem;
            exeName = exeName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'extra_target';
            if (usedNames.has(exeName)) {
                exeName = `${exeName}_${usedNames.size + 1}`;
            }
            usedNames.add(exeName);
            lines.push(`add_executable(\${PROJECT_NAME}_${exeName} ${this.quoteIfNeeded(mainFile)})`);
            lines.push(`target_link_libraries(\${PROJECT_NAME}_${exeName} PRIVATE \${PROJECT_NAME}_core)`);
            if (/test/i.test(mainFile)) {
                lines.push(`add_test(NAME \${PROJECT_NAME}_${exeName} COMMAND \${PROJECT_NAME}_${exeName})`);
            }
        }
        lines.push(CMakeGenerator.MARKER_EXTRA_TARGETS_END);
        return lines.join('\n');
    }
    /**
     * Generates a Windows post-build step using deploy_deps.ps1 or windeployqt
     */
    renderWindowsDeploySection(packages) {
        const qtPrefix = this.getQtTargetPrefix(packages);
        const lines = [
            CMakeGenerator.MARKER_DEPLOY_BEGIN,
            '# Do not edit between markers; automatically refreshed on update.',
            'if(WIN32)',
            '    if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/deploy_deps.ps1")',
            '        find_program(POWERSHELL_EXE powershell powershell.exe pwsh pwsh.exe)',
            '        if(POWERSHELL_EXE)',
            '            add_custom_command(TARGET ${PROJECT_NAME} POST_BUILD',
            '                COMMAND "${POWERSHELL_EXE}" -ExecutionPolicy Bypass -File "${CMAKE_CURRENT_SOURCE_DIR}/deploy_deps.ps1" -TargetDir "$<TARGET_FILE_DIR:${PROJECT_NAME}>"',
            '                COMMENT "Deploying complete dependencies via deploy_deps.ps1..."',
            '            )',
            '        endif()',
            `    elseif(TARGET ${qtPrefix}::qmake)`,
            `        get_target_property(_qmake_path ${qtPrefix}::qmake IMPORTED_LOCATION)`,
            '        get_filename_component(_qt_bin_dir "${_qmake_path}" DIRECTORY)',
            '        find_program(WINDEPLOYQT_EXE windeployqt HINTS "${_qt_bin_dir}")',
            '        if(WINDEPLOYQT_EXE)',
            '            add_custom_command(TARGET ${PROJECT_NAME} POST_BUILD',
            '                COMMAND "${WINDEPLOYQT_EXE}" --no-translations "$<TARGET_FILE:${PROJECT_NAME}>"',
            '                COMMENT "Deploying Qt runtime libraries..."',
            '            )',
            '        endif()',
            '    endif()',
            'endif()',
            CMakeGenerator.MARKER_DEPLOY_END
        ];
        return lines.join('\n');
    }
    /**
     * Generates a ready-to-use CMakePresets.json tailored to the detected local toolchains
     */
    generateCMakePresets(envInfo) {
        const generatorName = envInfo.hasNinja
            ? 'Ninja'
            : process.platform === 'win32'
                ? 'MinGW Makefiles'
                : 'Unix Makefiles';
        const cacheVariables = {
            CMAKE_EXPORT_COMPILE_COMMANDS: 'ON'
        };
        if (envInfo.hasVcpkgEnv) {
            cacheVariables.CMAKE_TOOLCHAIN_FILE = '$env{VCPKG_ROOT}/scripts/buildsystems/vcpkg.cmake';
        }
        if (envInfo.qtDirPath) {
            cacheVariables.CMAKE_PREFIX_PATH = '$env{QTDIR}';
        }
        if (envInfo.mingwBinPath) {
            cacheVariables.CMAKE_C_COMPILER = 'gcc';
            cacheVariables.CMAKE_CXX_COMPILER = 'g++';
        }
        const baseConfigurePreset = {
            name: 'base',
            hidden: true,
            generator: generatorName,
            binaryDir: '${sourceDir}/build/${presetName}',
            cacheVariables
        };
        const presetsObj = {
            version: 3,
            cmakeMinimumRequired: {
                major: 3,
                minor: 20,
                patch: 0
            },
            configurePresets: [
                baseConfigurePreset,
                {
                    name: 'debug',
                    displayName: 'Debug',
                    description: 'Debug build with symbols',
                    inherits: 'base',
                    cacheVariables: {
                        CMAKE_BUILD_TYPE: 'Debug'
                    }
                },
                {
                    name: 'release',
                    displayName: 'Release',
                    description: 'Optimized Release build',
                    inherits: 'base',
                    cacheVariables: {
                        CMAKE_BUILD_TYPE: 'Release'
                    }
                }
            ],
            buildPresets: [
                {
                    name: 'debug',
                    displayName: 'Build Debug',
                    configurePreset: 'debug'
                },
                {
                    name: 'release',
                    displayName: 'Build Release',
                    configurePreset: 'release'
                }
            ]
        };
        return JSON.stringify(presetsObj, null, 2) + '\n';
    }
    getUniqueUiDirectories(uiFiles) {
        const dirSet = new Set();
        for (const f of uiFiles) {
            const dir = path.dirname(f).replace(/\\/g, '/');
            if (dir && dir !== '.') {
                dirSet.add(dir);
            }
        }
        return Array.from(dirSet).sort();
    }
}
exports.CMakeGenerator = CMakeGenerator;
//# sourceMappingURL=generator.js.map