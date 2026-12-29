// Presentation only. Keep the OS launch catalog and learned workflows intact.
function key(label: string) {
  return label.replace(/[®™]/g, "").trim().replace(/\s+/g, " ").toLowerCase();
}

const hidden = new Set([
  "About Java", "Ahk2Exe", "Application Stack Builder",
  "AutoHotkey Dash", "AutoHotkey Window Spy", "Character Map",
  "Check For Updates", "Click to Do", "Command Prompt", "Component Services",
  "Configure Java", "Console RAR manual", "Control Panel",
  "Debuggable Package Manager", "Defragment and Optimize Drives", "Disk Cleanup",
  "Documentation", "Documentation for Desktop Apps", "Documentation for UWP Apps",
  "draw.io", "Event Viewer", "Exports", "Family", "Feedback Hub",
  "Game Bar", "GeForce Experience", "Get Help", "Get Started",
  "Git Bash", "Git CMD", "Git FAQs (Frequently Asked Questions)", "Git GUI",
  "Git Release Notes", "GPUView", "Green Hell", "Install Additional Tools for Node.js",
  "Installation notes", "Intel Graphics Command Center",
  "Intel Optane Memory and Storage Management", "iSCSI Initiator", "Lightshot",
  "Live captions", "Magnifier", "Microsoft Ultimate Word Games",
  "MinGW Command Prompt", "MinGW Installation Manager", "Mixed Reality Portal",
  "Modify or Remove MinGW", "Music Maker Jam", "Nahimic", "Nahimic Companion",
  "Narrator", "News", "Node.js", "Node.js command prompt", "Node.js documentation",
  "Node.js website", "NVIDIA Control Panel", "On-Screen Keyboard", "OneDrive",
  "OneNote for Windows 10", "PC Health Check", "Performance Monitor",
  "pgAdmin documentation", "Phone Link",
  "PostgreSQL documentation", "PostgreSQL release notes",
  "Quick Assist", "Realtek Audio Console", "Recovery Drive", "Reference Documentation",
  "Registry Editor", "Release Notes", "Reload Configuration", "Remote Desktop",
  "Remote Desktop Connection", "Resource Monitor", "Sample Desktop Apps", "Sample UWP Apps",
  "SQL Shell (psql)", "Steam", "System Configuration", "System Information",
  "WSL", "WSL Settings", "WinRAR help", "Wireless Display", "WizTree",
  "Windows Performance Analyzer", "Windows Performance Recorder",
  "What is new in the latest version", "Windows App Cert Kit", "Windows Backup",
  "Windows Defender Firewall with Advanced Security", "Tools for Desktop Apps",
  "Tools for UWP Apps", "Translator", "Tùy chọn ngôn ngữ cho Office",
  "Office Language Preferences",
  "Steps Recorder", "Uninstall Node.js", "VideoLAN Website", "Visit Java.com",
  "Windows Memory Diagnostic", "Windows Tools",
].map(key));

// Match versioned shortcuts without suppressing the parent application.
const variants = [
  /^sql server( \d{4})? (error and usage reporting|import and export data|installation center)( \((32|64)-bit\))?$/,
  /^sql server profiler( \d+(\.\d+)*)?$/,
  /^(x64|x86|arm64)(_(x64|x86|arm64))? (native|cross) tools command prompt for (vs|visual studio)( \d{4})?$/,
  /^windows powershell( ise( \d+(\.\d+)*)?)?( \((x86|x64|arm64)\))?$/,
  /^python \d+(\.\d+)*( manuals| module docs)?( \((32|64)-bit\))?$/,
  /^(analysis services deployment wizard|database engine tuning advisor)( \d+(\.\d+)*)?$/,
  /^application verifier( \((wow|x64|x86|arm64)\))?$/,
  /^blend for visual studio( \d{4})?$/,
  /^developer (command prompt|powershell) for (vs|visual studio)( \d{4})?$/,
  /^idle \(python \d+(\.\d+)*( (32|64)-bit)?\)$/,
  /^odbc data sources( \((32|64)-bit\))?$/,
  /^pgadmin( \d+(\.\d+)*| iii)?$/,
];

export function visibleInLibrary(name: string) {
  const label = key(name);
  return !hidden.has(label) && !variants.some(pattern => pattern.test(label));
}
