import importlib.util
import json
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('package_server', Path(__file__).with_name('package-server.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class IPProfileTests(unittest.TestCase):
    def test_public_pin_and_private_nat_are_kept_separate(self):
        files = module.ip_profile('9.9.9.9', '192.168.20.5')
        self.assertIn("-PublicOrigin 'https://9.9.9.9'", files['deploy/windows/Install-ThisServer.ps1'])
        self.assertNotIn('192.168.20.5', files['deploy/windows/Install-ThisServer.ps1'])
        self.assertIn('192.168.20.5:443', files['INSTALL-THIS-SERVER-fa.md'])
        self.assertIn("-PublicIP '9.9.9.9'", files['deploy/windows/Start-ThisServerProxy.ps1'])
        self.assertFalse(json.loads(files['installation-profile.json'])['certificate_issued'])
        self.assertFalse(any(name.endswith('/.env') for name in files))

    def test_rejects_nonpublic_or_unsafe_server_addresses(self):
        for address in ('127.0.0.1', '192.168.1.2', '0.0.0.0', '::1', '9.9.9.9;evil', "9.9.9.9'", 'https://9.9.9.9'):
            with self.subTest(address=address), self.assertRaises(ValueError):
                module.ip_profile(address, '192.168.20.5')

    def test_local_address_must_really_be_private_ipv4(self):
        for address in ('9.9.9.9', '127.0.0.1', '::1', '192.168.20.5;evil'):
            with self.subTest(address=address), self.assertRaises(ValueError):
                module.ip_profile('9.9.9.9', address)

if __name__ == '__main__':
    unittest.main()
