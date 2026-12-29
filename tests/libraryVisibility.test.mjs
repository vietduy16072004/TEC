import test from "node:test";
import assert from "node:assert/strict";
import {visibleInLibrary} from "../src/libraryVisibility.ts";

test("hide secondary Windows shortcuts across versions and architectures",()=>{
  for(const name of ["Steps Recorder", "Uninstall Node.js", "VideoLAN Website", "Visit Java.com",
    "Windows Memory Diagnostic", "Windows Tools",
    "About Java", "Application Verifier (WOW)", "Application Verifier (X64)",
    "Developer PowerShell for VS 2022", "Developer Command Prompt for VS 2026",
    "Intel® Optane™ Memory and Storage Management", "IDLE (Python 3.12 64-bit)",
    "Git GUI", "ODBC Data Sources (32-bit)", "ODBC Data Sources (64-bit)",
    "SQL Server 2022 Error and Usage Reporting", "SQL Server 2022 Import and Export Data (64-bit)",
    "SQL Server 2022 Installation Center (64-bit)", "SQL Server 2025 Installation Center (64-bit)",
    "SQL Server Profiler 19", "SQL Shell (psql)", "Steam", "System Configuration", "System Information",
    "WSL", "WSL Settings", "x64 Native Tools Command Prompt for VS 2022",
    "x86_x64 Cross Tools Command Prompt for VS 2022", "x86 Native Tools Command Prompt for VS 2022",
    "x64_x86 Cross Tools Command Prompt for VS 2022",
    "WinRAR help", "Wireless Display", "WizTree", "Windows Performance Analyzer",
    "Windows Performance Recorder", "Windows PowerShell", "Windows PowerShell ISE 5.1 (x86)",
    "Windows PowerShell ISE 5.1", "Windows PowerShell (x86)", "What is new in the latest version",
    "Windows App Cert Kit", "Windows Backup", "Windows Defender Firewall with Advanced Security",
    "Tools for Desktop Apps", "Tools for UWP Apps", "Translator", "Tùy chọn ngôn ngữ cho Office",
    "PostgreSQL documentation", "PostgreSQL release notes", "Python 3.12 (64-bit)",
    "Python 3.13 Manuals (32-bit)", "Python 3.12 Module Docs (64-bit)", "Quick Assist",
    "Realtek Audio Console", "Recovery Drive", "Reference Documentation", "Registry Editor",
    "Release Notes", "Reload Configuration", "Remote Desktop", "Remote Desktop Connection",
    "Resource Monitor", "Sample Desktop Apps", "Sample UWP Apps", "pgAdmin III", "pgAdmin 4", "OneNote for Windows 10", "  LIVE  CAPTIONS ", "draw.io"])
    assert.equal(visibleInLibrary(name),false,name);
});
test("keep unmarked neighbors, unrelated names and websites",()=>{
  for(const name of ["Access","GitHub Desktop","OneNote","Visual Studio 2022","Visual Studio Code",
    "Computer Management","Docker Desktop","File Explorer","Photos","Apexbolt Communications",
    "SQL Server Management Studio Management Studio 19","Terminal","Task Manager","WinRAR",
    "Sound Recorder","Discord","Windows Software Development Kit","Windows Security","Word","TikTok","UnikeyNT","Postman","PowerPoint","Proton VPN","Run","Services","Settings","Skydive","Dragon Center","News Reader","https://draw.io","https://github.com","Spotify","New User App"])
    assert.equal(visibleInLibrary(name),true,name);
});
