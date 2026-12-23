"""检查已跟踪文件，防止凭据、原型开关和远程字体进入生产版本。"""
from pathlib import Path
import ipaddress
import re
import subprocess
import sys

paths = subprocess.check_output(['git', 'ls-files', '-z']).decode().split('\0')
issues = []
forbidden = re.compile(r'sync[\W_]*' + 'c' + 'h' + 'i' + 'p', re.I)
credentials = re.compile(r'-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----|gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[a-zA-Z0-9_]{40,}|\bAKIA[A-Z0-9]{16}\b|cvu_api_[a-zA-Z0-9_-]{40,}')
addresses = re.compile(r'(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])')
for raw in paths:
    if not raw:
        continue
    path = Path(raw)
    if path.suffix.lower() in {'.jks', '.keystore', '.p12', '.pem', '.key', '.db', '.apk', '.aab', '.zip'} or path.name.startswith('.env') and path.name != '.env.example':
        issues.append(f'{raw} 含私密或本地构建文件')
    if path.suffix in {'.png', '.webp', '.jpg', '.woff2', '.jar'}:
        continue
    text = path.read_text(encoding='utf-8-sig')
    if forbidden.search(raw) or forbidden.search(text):
        issues.append(f'{raw} 含禁用名称')
    if credentials.search(text):
        issues.append(f'{raw} 含疑似密钥')
    if raw.startswith('web/src/') or raw.startswith('web/public/') or raw == 'web/index.html':
        if re.search(r'fonts\.(googleapis|gstatic)\.com|PROTOTYPE|proto-bar|SP_DATA', text):
            issues.append(f'{raw} 含远程字体或演示功能')
    if not raw.endswith(('go.sum', 'package-lock.json', '.gradle')):
        for value in addresses.findall(text):
            try:
                address = ipaddress.ip_address(value)
            except ValueError:
                continue
            if address.is_global:
                issues.append(f'{raw} 含非文档用公网地址')
                break
manifest = Path('android/app/src/main/AndroidManifest.xml').read_text(encoding='utf-8')
policy = Path('android/app/src/main/res/xml/network_security_config.xml').read_text(encoding='utf-8')
if 'android:usesCleartextTraffic="false"' not in manifest or 'cleartextTrafficPermitted="false"' not in policy:
    issues.append('安卓必须禁止明文流量')
if issues:
    sys.exit('\n'.join(issues))
print('源码、凭据、网络策略检查通过')
