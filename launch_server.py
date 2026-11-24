"""Windows diagnostic relay: keep Flask output visible and copy it to a log."""
from __future__ import annotations
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LOG = ROOT / 'flowopt_startup.log'

def main() -> int:
    with LOG.open('a', encoding='utf-8', errors='replace') as log:
        log.write('\nStarting server...\n')
        log.flush()
        proc = subprocess.Popen(
            [sys.executable, '-u', str(ROOT / 'app.py')],
            cwd=str(ROOT), stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, encoding='utf-8', errors='replace', bufsize=1,
            env={**os.environ, 'PYTHONIOENCODING': 'utf-8'},
        )
        try:
            assert proc.stdout is not None
            for line in proc.stdout:
                print(line, end='', flush=True)
                log.write(line)
                log.flush()
            code = proc.wait()
        except KeyboardInterrupt:
            proc.terminate()
            try: proc.wait(timeout=3)
            except subprocess.TimeoutExpired: proc.kill(); proc.wait()
            code = 0
        log.write(f'Server exit code: {code}\n')
        return code

if __name__ == '__main__':
    raise SystemExit(main())
