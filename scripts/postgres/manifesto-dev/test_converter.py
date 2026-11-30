import hashlib
import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('manifest_converter', Path(__file__).with_name('convert-snapshot-manifest.py'))
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class ConverterTest(unittest.TestCase):
    def test_copied_inventory_binds_version_and_rejects_changed_contents(self):
        tenant = 'f26c1d09-466c-4e88-9ffa-87a8e8e1e001'
        order = 'f26c1d09-466c-4e88-9ffa-87a8e8e1e002'
        obj = 'f26c1d09-466c-4e88-9ffa-87a8e8e1e003'
        filename = 'f26c1d09-466c-4e88-9ffa-87a8e8e1e004'
        path = f'{tenant}/{order}/avaria/{filename}.jpg'
        data = b'arquivo ficticio de teste'
        entry = {'id': obj, 'bucket': 'order-attachments', 'name': path, 'version': 'v1', 'sha256': hashlib.sha256(data).hexdigest(), 'bytes': len(data), 'local': obj}
        row = {'id': obj, 'bucket': entry['bucket'], 'name': path, 'name_valid': True, 'size': str(len(data)), 'version': 'v1', 'version_valid': True}
        with tempfile.TemporaryDirectory(prefix='anjolav-conversor-') as tmp:
            root = Path(os.path.realpath(tmp))
            source = root / 'source'; stage = root / 'stage'
            source.mkdir(mode=0o700); stage.mkdir(mode=0o700)
            copied = source / obj; copied.write_bytes(data); copied.chmod(0o600)
            manifest = root / 'manifest.json'; manifest.write_text(json.dumps([entry])); manifest.chmod(0o600)
            selected, skipped, kind = mod.load_snapshot(str(manifest), None)
            self.assertEqual((len(selected), skipped, kind), (1, 0, 'copied_inventory'))
            _, source_fd = mod.directory(str(source)); _, stage_fd = mod.directory(str(stage))
            try:
                output = mod.bind_items(selected, [row], source_fd, kind)
                self.assertEqual(output['version'], 2)
                self.assertEqual(output['objects'][0]['objectVersion'], 'v1')
                mod.stage_copies(selected, source_fd, stage_fd)
                self.assertEqual((stage / obj).read_bytes(), data)
                with self.assertRaises(mod.ConversionError):
                    mod.stage_copies(selected, source_fd, stage_fd)
                with self.assertRaises(mod.ConversionError):
                    mod.bind_items(selected, [{**row, 'version': 'wrong'}], source_fd, kind)
                copied.write_bytes(b'arquivo adulterado')
                with self.assertRaises(mod.ConversionError):
                    mod.bind_items(selected, [row], source_fd, kind)
            finally:
                os.close(source_fd); os.close(stage_fd)

if __name__ == '__main__':
    unittest.main()
