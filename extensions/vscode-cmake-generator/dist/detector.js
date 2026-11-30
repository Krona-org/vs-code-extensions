"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DependencyDetector = void 0;
const QT_WIDGETS_HEADERS = new Set([
    'QApplication',
    'QWidget',
    'QMainWindow',
    'QPushButton',
    'QLabel',
    'QLineEdit',
    'QDialog',
    'QTableView',
    'QTreeView',
    'QListView',
    'QComboBox',
    'QCheckBox',
    'QRadioButton',
    'QMenuBar',
    'QToolBar',
    'QStatusBar',
    'QMessageBox',
    'QFileDialog',
    'QVBoxLayout',
    'QHBoxLayout',
    'QGridLayout',
    'QFormLayout',
    'QStackedWidget',
    'QTabWidget',
    'QGroupBox',
    'QScrollArea',
    'QSplitter'
]);
const QT_GUI_HEADERS = new Set([
    'QGuiApplication',
    'QPainter',
    'QImage',
    'QPixmap',
    'QColor',
    'QFont',
    'QPen',
    'QBrush',
    'QIcon',
    'QWindow',
    'QScreen',
    'QKeyEvent',
    'QMouseEvent',
    'QPaintEvent',
    'QStandardItemModel'
]);
const QT_NETWORK_HEADERS = new Set([
    'QTcpSocket',
    'QTcpServer',
    'QUdpSocket',
    'QNetworkAccessManager',
    'QNetworkRequest',
    'QNetworkReply',
    'QHostAddress',
    'QSslSocket'
]);
const QT_SQL_HEADERS = new Set([
    'QSqlDatabase',
    'QSqlQuery',
    'QSqlError',
    'QSqlTableModel',
    'QSqlRecord',
    'QSqlQueryModel'
]);
const QT_SVG_HEADERS = new Set(['QSvgRenderer', 'QSvgWidget', 'QGraphicsSvgItem']);
const QT_XML_HEADERS = new Set([
    'QDomDocument',
    'QDomElement',
    'QXmlStreamReader',
    'QXmlStreamWriter'
]);
const QT_QML_HEADERS = new Set([
    'QQmlEngine',
    'QQmlApplicationEngine',
    'QQmlComponent',
    'QQmlContext'
]);
const QT_QUICK_HEADERS = new Set(['QQuickView', 'QQuickItem', 'QQuickWidget', 'QQuickWindow']);
const QT_PRINTSUPPORT_HEADERS = new Set(['QPrinter', 'QPrintDialog', 'QPrintPreviewDialog']);
const QT_SERIALPORT_HEADERS = new Set(['QSerialPort', 'QSerialPortInfo']);
const QT_SERIALBUS_HEADERS = new Set(['QCanBus', 'QCanBusDevice', 'QModbusClient']);
const QT_OPENGL_HEADERS = new Set([
    'QOpenGLWidget',
    'QOpenGLFunctions',
    'QOpenGLShaderProgram',
    'QOpenGLBuffer'
]);
const QT_CONCURRENT_HEADERS = new Set(['QtConcurrent', 'QtConcurrentRun', 'QtConcurrentMap']);
const QT_TEST_HEADERS = new Set(['QTest', 'QSignalSpy']);
const THREAD_HEADERS = new Set([
    'thread',
    'pthread.h',
    'mutex',
    'shared_mutex',
    'condition_variable',
    'future',
    'semaphore',
    'latch',
    'barrier'
]);
const WIN32_HEADER_TO_LIB = {
    'winsock2.h': 'ws2_32',
    'ws2tcpip.h': 'ws2_32',
    'winsock.h': 'ws2_32',
    'mswsock.h': 'mswsock',
    'iphlpapi.h': 'iphlpapi',
    'winmm.h': 'winmm',
    'mmsystem.h': 'winmm',
    'setupapi.h': 'setupapi',
    'dbghelp.h': 'dbghelp',
    'wincrypt.h': 'crypt32',
    'shlwapi.h': 'shlwapi',
    'wbemidl.h': 'wbemuuid',
    'psapi.h': 'psapi',
    'dwmapi.h': 'dwmapi',
    'uxtheme.h': 'uxtheme',
    'wininet.h': 'wininet',
    'winhttp.h': 'winhttp',
    'version.h': 'version',
    'netapi32.h': 'netapi32',
    'userenv.h': 'userenv'
};
class DependencyDetector {
    hasMain = false;
    mainFiles = [];
    qtComponents = new Set();
    win32SystemLibs = new Set();
    hasQObject = false;
    hasUiFiles = false;
    hasQrcFiles = false;
    hasProtoFiles = false;
    // Third-party libraries flags
    hasThreads = false;
    hasProtobuf = false;
    hasOpenMP = false;
    hasOpenCV = false;
    hasBoost = false;
    hasZeroMQ = false;
    hasCppZmq = false;
    hasLibArchive = false;
    hasOpenSSL = false;
    hasNlohmannJson = false;
    hasFmt = false;
    hasSpdlog = false;
    hasSqlite3 = false;
    hasZlib = false;
    hasCurl = false;
    hasEigen3 = false;
    hasGTest = false;
    // Track #include "ui_*.h" with line numbers for Problems diagnostics
    uiIncludeRefs = [];
    // Pre-compiled regular expressions
    static COMMENT_REGEX = /\/\/.*$|\/\*[\s\S]*?\*\//gm;
    static MAIN_REGEX = /\b(?:int|void|auto)\s+(?:main|wmain|_tmain|WinMain|wWinMain)\s*\([^)]*\)/;
    static Q_MACRO_REGEX = /\b(?:Q_OBJECT|Q_GADGET|Q_NAMESPACE)\b/;
    static OMP_PRAGMA_REGEX = /^\s*#\s*pragma\s+omp\b/m;
    static INCLUDE_GLOBAL_REGEX = /^\s*#\s*include\s*[<"]([^>"]+)[>"]/gm;
    static UI_HEADER_REGEX = /^(?:.*\/)?ui_([A-Za-z0-9_-]+)\.h$/;
    setHasUiFiles(value) {
        if (value) {
            this.hasUiFiles = true;
            this.qtComponents.add('Core');
            this.qtComponents.add('Gui');
            this.qtComponents.add('Widgets');
        }
    }
    setHasQrcFiles(value) {
        if (value) {
            this.hasQrcFiles = true;
            this.qtComponents.add('Core');
        }
    }
    setHasProtoFiles(value) {
        if (value) {
            this.hasProtoFiles = true;
            this.hasProtobuf = true;
        }
    }
    setHasProtobuf(value) {
        if (value) {
            this.hasProtobuf = true;
        }
    }
    getUiIncludeReferences() {
        return this.uiIncludeRefs;
    }
    getWin32SystemLibs() {
        return Array.from(this.win32SystemLibs).sort();
    }
    analyzeFileContent(filePath, rawContent, isHeader) {
        // Replace comments while preserving newline count so line numbers stay accurate
        const content = rawContent.replace(DependencyDetector.COMMENT_REGEX, (match) => match.replace(/[^\n]/g, ' '));
        // 1. Detect main function (only in source files)
        if (!isHeader && DependencyDetector.MAIN_REGEX.test(content)) {
            this.hasMain = true;
            this.mainFiles.push(filePath);
        }
        // 2. Check for Q_OBJECT / Q_GADGET / Q_NAMESPACE macros
        if (!this.hasQObject && DependencyDetector.Q_MACRO_REGEX.test(content)) {
            this.hasQObject = true;
            this.qtComponents.add('Core');
        }
        // 3. Check for OpenMP pragma if not yet detected
        if (!this.hasOpenMP && DependencyDetector.OMP_PRAGMA_REGEX.test(content)) {
            this.hasOpenMP = true;
        }
        // 4. Single-pass extraction of all #include directives in the file
        DependencyDetector.INCLUDE_GLOBAL_REGEX.lastIndex = 0;
        let match;
        while ((match = DependencyDetector.INCLUDE_GLOBAL_REGEX.exec(content)) !== null) {
            const header = match[1].trim();
            this.analyzeIncludeHeader(filePath, header, content, match.index);
        }
    }
    analyzeIncludeHeader(filePath, header, content, matchIndex) {
        // Track #include "ui_*.h" for missing .ui form validation
        const uiMatch = DependencyDetector.UI_HEADER_REGEX.exec(header);
        if (uiMatch) {
            const line = this.computeLineNumber(content, matchIndex);
            this.uiIncludeRefs.push({
                sourceFile: filePath,
                uiHeader: header,
                expectedUiFile: `${uiMatch[1]}.ui`,
                line
            });
            this.qtComponents.add('Core');
            this.qtComponents.add('Gui');
            this.qtComponents.add('Widgets');
            return;
        }
        // Check Windows SDK headers that require explicit system libraries (ws2_32, iphlpapi, etc.)
        const lowerHeader = header.toLowerCase();
        const winLib = WIN32_HEADER_TO_LIB[lowerHeader];
        if (winLib) {
            this.win32SystemLibs.add(winLib);
            return;
        }
        // Standard / POSIX Threads
        if (!this.hasThreads && THREAD_HEADERS.has(header)) {
            this.hasThreads = true;
            return;
        }
        // OpenMP
        if (!this.hasOpenMP && header === 'omp.h') {
            this.hasOpenMP = true;
            return;
        }
        // Protobuf
        if (!this.hasProtobuf && header.startsWith('google/protobuf/')) {
            this.hasProtobuf = true;
            return;
        }
        // OpenCV
        if (!this.hasOpenCV && header.startsWith('opencv2/')) {
            this.hasOpenCV = true;
            return;
        }
        // Boost
        if (!this.hasBoost && header.startsWith('boost/')) {
            this.hasBoost = true;
            return;
        }
        // ZeroMQ / cppzmq
        if (header === 'zmq.h') {
            this.hasZeroMQ = true;
            return;
        }
        if (header === 'zmq.hpp' || header === 'zmq_addon.hpp') {
            this.hasZeroMQ = true;
            this.hasCppZmq = true;
            return;
        }
        // LibArchive
        if (!this.hasLibArchive && (header === 'archive.h' || header === 'archive_entry.h')) {
            this.hasLibArchive = true;
            return;
        }
        // OpenSSL
        if (!this.hasOpenSSL && header.startsWith('openssl/')) {
            this.hasOpenSSL = true;
            return;
        }
        // nlohmann_json
        if (!this.hasNlohmannJson &&
            (header === 'nlohmann/json.hpp' || header === 'nlohmann/json_fwd.hpp')) {
            this.hasNlohmannJson = true;
            return;
        }
        // fmt
        if (!this.hasFmt && header.startsWith('fmt/')) {
            this.hasFmt = true;
            return;
        }
        // spdlog
        if (!this.hasSpdlog && header.startsWith('spdlog/')) {
            this.hasSpdlog = true;
            return;
        }
        // SQLite3
        if (!this.hasSqlite3 && header === 'sqlite3.h') {
            this.hasSqlite3 = true;
            return;
        }
        // ZLIB
        if (!this.hasZlib && header === 'zlib.h') {
            this.hasZlib = true;
            return;
        }
        // CURL
        if (!this.hasCurl && header.startsWith('curl/')) {
            this.hasCurl = true;
            return;
        }
        // Eigen3
        if (!this.hasEigen3 && (header.startsWith('Eigen/') || header.startsWith('eigen3/Eigen/'))) {
            this.hasEigen3 = true;
            return;
        }
        // GoogleTest / GMock
        if (!this.hasGTest && (header.startsWith('gtest/') || header.startsWith('gmock/'))) {
            this.hasGTest = true;
            return;
        }
        // Qt detection (only check headers starting with 'Q')
        if (header.startsWith('Q')) {
            this.classifyQtHeader(header);
        }
    }
    computeLineNumber(content, charIndex) {
        let line = 0;
        for (let i = 0; i < charIndex; i++) {
            if (content.charCodeAt(i) === 10) {
                line++;
            }
        }
        return line;
    }
    classifyQtHeader(header) {
        const slashIdx = header.indexOf('/');
        if (slashIdx !== -1) {
            const modulePrefix = header.substring(0, slashIdx);
            const baseHeader = header.substring(slashIdx + 1);
            this.addQtModuleByPrefix(modulePrefix);
            if (baseHeader) {
                this.classifyQtClassHeader(baseHeader);
            }
            return;
        }
        this.classifyQtClassHeader(header);
    }
    addQtModuleByPrefix(prefix) {
        switch (prefix) {
            case 'QtCore':
                this.qtComponents.add('Core');
                break;
            case 'QtGui':
                this.qtComponents.add('Core');
                this.qtComponents.add('Gui');
                break;
            case 'QtWidgets':
                this.qtComponents.add('Core');
                this.qtComponents.add('Gui');
                this.qtComponents.add('Widgets');
                break;
            case 'QtNetwork':
                this.qtComponents.add('Core');
                this.qtComponents.add('Network');
                break;
            case 'QtSql':
                this.qtComponents.add('Core');
                this.qtComponents.add('Sql');
                break;
            case 'QtSvg':
                this.qtComponents.add('Core');
                this.qtComponents.add('Gui');
                this.qtComponents.add('Widgets');
                this.qtComponents.add('Svg');
                break;
            case 'QtXml':
                this.qtComponents.add('Core');
                this.qtComponents.add('Xml');
                break;
            case 'QtQml':
                this.qtComponents.add('Core');
                this.qtComponents.add('Qml');
                break;
            case 'QtQuick':
                this.qtComponents.add('Core');
                this.qtComponents.add('Gui');
                this.qtComponents.add('Qml');
                this.qtComponents.add('Quick');
                break;
            case 'QtQuickWidgets':
                this.qtComponents.add('Core');
                this.qtComponents.add('Gui');
                this.qtComponents.add('Widgets');
                this.qtComponents.add('Qml');
                this.qtComponents.add('Quick');
                this.qtComponents.add('QuickWidgets');
                break;
            case 'QtPrintSupport':
                this.qtComponents.add('Core');
                this.qtComponents.add('Gui');
                this.qtComponents.add('Widgets');
                this.qtComponents.add('PrintSupport');
                break;
            case 'QtSerialPort':
                this.qtComponents.add('Core');
                this.qtComponents.add('SerialPort');
                break;
            case 'QtSerialBus':
                this.qtComponents.add('Core');
                this.qtComponents.add('SerialBus');
                break;
            case 'QtOpenGL':
            case 'QtOpenGLWidgets':
                this.qtComponents.add('Core');
                this.qtComponents.add('Gui');
                this.qtComponents.add('OpenGL');
                break;
            case 'QtConcurrent':
                this.qtComponents.add('Core');
                this.qtComponents.add('Concurrent');
                break;
            case 'QtTest':
                this.qtComponents.add('Core');
                this.qtComponents.add('Test');
                break;
            default:
                if (/^Qt[A-Z][A-Za-z0-9]+$/.test(prefix)) {
                    this.qtComponents.add('Core');
                }
                break;
        }
    }
    classifyQtClassHeader(className) {
        if (!/^Q[A-Z][A-Za-z0-9]*$/.test(className) && !/^Qt[A-Z][A-Za-z0-9]*$/.test(className)) {
            return;
        }
        this.qtComponents.add('Core');
        if (QT_WIDGETS_HEADERS.has(className)) {
            this.qtComponents.add('Gui');
            this.qtComponents.add('Widgets');
        }
        else if (QT_GUI_HEADERS.has(className)) {
            this.qtComponents.add('Gui');
        }
        else if (QT_NETWORK_HEADERS.has(className)) {
            this.qtComponents.add('Network');
        }
        else if (QT_SQL_HEADERS.has(className)) {
            this.qtComponents.add('Sql');
        }
        else if (QT_SVG_HEADERS.has(className)) {
            this.qtComponents.add('Gui');
            this.qtComponents.add('Widgets');
            this.qtComponents.add('Svg');
        }
        else if (QT_XML_HEADERS.has(className)) {
            this.qtComponents.add('Xml');
        }
        else if (QT_QML_HEADERS.has(className)) {
            this.qtComponents.add('Qml');
        }
        else if (className === 'QQuickWidget') {
            this.qtComponents.add('Gui');
            this.qtComponents.add('Widgets');
            this.qtComponents.add('Qml');
            this.qtComponents.add('Quick');
            this.qtComponents.add('QuickWidgets');
        }
        else if (QT_QUICK_HEADERS.has(className)) {
            this.qtComponents.add('Gui');
            this.qtComponents.add('Qml');
            this.qtComponents.add('Quick');
        }
        else if (QT_PRINTSUPPORT_HEADERS.has(className)) {
            this.qtComponents.add('Gui');
            this.qtComponents.add('Widgets');
            this.qtComponents.add('PrintSupport');
        }
        else if (QT_SERIALPORT_HEADERS.has(className)) {
            this.qtComponents.add('SerialPort');
        }
        else if (QT_SERIALBUS_HEADERS.has(className)) {
            this.qtComponents.add('SerialBus');
        }
        else if (QT_OPENGL_HEADERS.has(className)) {
            this.qtComponents.add('Gui');
            this.qtComponents.add('OpenGL');
        }
        else if (QT_CONCURRENT_HEADERS.has(className)) {
            this.qtComponents.add('Concurrent');
        }
        else if (QT_TEST_HEADERS.has(className)) {
            this.qtComponents.add('Test');
        }
    }
    addQtComponent(component) {
        this.qtComponents.add(component);
    }
    getHasMain() {
        return this.hasMain;
    }
    getMainFiles() {
        return this.mainFiles;
    }
    getDetectedPackages(qtVersionPreference) {
        const packages = [];
        // 1. Qt
        if (this.qtComponents.size > 0 || this.hasUiFiles || this.hasQrcFiles || this.hasQObject) {
            const components = Array.from(this.qtComponents);
            const sortOrder = ['Core', 'Gui', 'Widgets'];
            components.sort((a, b) => {
                const idxA = sortOrder.indexOf(a);
                const idxB = sortOrder.indexOf(b);
                if (idxA !== -1 && idxB !== -1)
                    return idxA - idxB;
                if (idxA !== -1)
                    return -1;
                if (idxB !== -1)
                    return 1;
                return a.localeCompare(b);
            });
            const isAuto = qtVersionPreference === 'Auto';
            const qtName = isAuto ? 'Qt' : qtVersionPreference;
            const targetNamespace = isAuto ? 'Qt${QT_VERSION_MAJOR}' : qtVersionPreference;
            const compStr = components.join(' ');
            packages.push({
                name: qtName,
                components,
                linkTargets: components.map((comp) => `${targetNamespace}::${comp}`),
                findCommands: isAuto
                    ? [
                        `find_package(QT NAMES Qt6 Qt5 REQUIRED COMPONENTS ${compStr})`,
                        `find_package(Qt\${QT_VERSION_MAJOR} REQUIRED COMPONENTS ${compStr})`
                    ]
                    : [`find_package(${qtName} REQUIRED COMPONENTS ${compStr})`],
                requiresAutoMoc: true,
                requiresAutoUic: this.hasUiFiles || components.includes('Widgets'),
                requiresAutoRcc: this.hasQrcFiles
            });
        }
        // 2. Threads
        if (this.hasThreads) {
            packages.push({
                name: 'Threads',
                components: [],
                linkTargets: ['Threads::Threads'],
                findCommands: ['find_package(Threads REQUIRED)']
            });
        }
        // 3. Protobuf
        if (this.hasProtobuf) {
            packages.push({
                name: 'Protobuf',
                components: [],
                linkTargets: this.hasProtoFiles
                    ? []
                    : [
                        'protobuf::libprotobuf',
                        '$<$<TARGET_EXISTS:absl::abseil_dll>:absl::abseil_dll>'
                    ],
                findCommands: [
                    'find_package(Protobuf REQUIRED)',
                    'find_package(absl QUIET CONFIG)'
                ]
            });
        }
        // 4. OpenMP
        if (this.hasOpenMP) {
            packages.push({
                name: 'OpenMP',
                components: [],
                linkTargets: ['OpenMP::OpenMP_CXX'],
                findCommands: ['find_package(OpenMP REQUIRED)']
            });
        }
        // 5. OpenCV
        if (this.hasOpenCV) {
            packages.push({
                name: 'OpenCV',
                components: [],
                linkTargets: ['${OpenCV_LIBS}'],
                findCommands: ['find_package(OpenCV REQUIRED)']
            });
        }
        // 6. Boost
        if (this.hasBoost) {
            packages.push({
                name: 'Boost',
                components: [],
                linkTargets: ['Boost::boost'],
                findCommands: ['find_package(Boost REQUIRED)']
            });
        }
        // 7. ZeroMQ / cppzmq
        if (this.hasZeroMQ) {
            const findCmds = [
                'find_package(ZeroMQ QUIET)',
                'if(NOT ZeroMQ_FOUND)',
                '    find_package(PkgConfig QUIET)',
                '    if(PkgConfig_FOUND)',
                '        pkg_check_modules(ZeroMQ REQUIRED IMPORTED_TARGET libzmq)',
                '    endif()',
                'endif()'
            ];
            if (this.hasCppZmq) {
                findCmds.push('find_package(cppzmq QUIET)');
            }
            packages.push({
                name: 'ZeroMQ',
                components: [],
                linkTargets: [
                    '$<IF:$<TARGET_EXISTS:libzmq>,libzmq,$<IF:$<TARGET_EXISTS:PkgConfig::ZeroMQ>,PkgConfig::ZeroMQ,zmq>>'
                ],
                findCommands: findCmds
            });
        }
        // 8. LibArchive
        if (this.hasLibArchive) {
            packages.push({
                name: 'LibArchive',
                components: [],
                linkTargets: ['LibArchive::LibArchive'],
                findCommands: ['find_package(LibArchive REQUIRED)']
            });
        }
        // 9. OpenSSL
        if (this.hasOpenSSL) {
            packages.push({
                name: 'OpenSSL',
                components: [],
                linkTargets: ['OpenSSL::SSL', 'OpenSSL::Crypto'],
                findCommands: ['find_package(OpenSSL REQUIRED)']
            });
        }
        // 10. nlohmann_json
        if (this.hasNlohmannJson) {
            packages.push({
                name: 'nlohmann_json',
                components: [],
                linkTargets: ['nlohmann_json::nlohmann_json'],
                findCommands: ['find_package(nlohmann_json REQUIRED)']
            });
        }
        // 11. fmt
        if (this.hasFmt) {
            packages.push({
                name: 'fmt',
                components: [],
                linkTargets: ['fmt::fmt'],
                findCommands: ['find_package(fmt REQUIRED)']
            });
        }
        // 12. spdlog
        if (this.hasSpdlog) {
            packages.push({
                name: 'spdlog',
                components: [],
                linkTargets: ['spdlog::spdlog'],
                findCommands: ['find_package(spdlog REQUIRED)']
            });
        }
        // 13. SQLite3
        if (this.hasSqlite3) {
            packages.push({
                name: 'SQLite3',
                components: [],
                linkTargets: ['SQLite::SQLite3'],
                findCommands: ['find_package(SQLite3 REQUIRED)']
            });
        }
        // 14. ZLIB
        if (this.hasZlib) {
            packages.push({
                name: 'ZLIB',
                components: [],
                linkTargets: ['ZLIB::ZLIB'],
                findCommands: ['find_package(ZLIB REQUIRED)']
            });
        }
        // 15. CURL
        if (this.hasCurl) {
            packages.push({
                name: 'CURL',
                components: [],
                linkTargets: ['CURL::libcurl'],
                findCommands: ['find_package(CURL REQUIRED)']
            });
        }
        // 16. Eigen3
        if (this.hasEigen3) {
            packages.push({
                name: 'Eigen3',
                components: [],
                linkTargets: ['Eigen3::Eigen'],
                findCommands: ['find_package(Eigen3 REQUIRED)']
            });
        }
        // 17. GTest
        if (this.hasGTest) {
            packages.push({
                name: 'GTest',
                components: [],
                linkTargets: ['GTest::gtest', 'GTest::gtest_main'],
                findCommands: ['find_package(GTest REQUIRED)']
            });
        }
        return packages;
    }
}
exports.DependencyDetector = DependencyDetector;
//# sourceMappingURL=detector.js.map