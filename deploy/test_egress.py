import importlib.util
import unittest
from unittest.mock import patch
from pathlib import Path

spec = importlib.util.spec_from_file_location("egress", Path(__file__).with_name("egress.py"))
egress = importlib.util.module_from_spec(spec)
spec.loader.exec_module(egress)


class EgressTests(unittest.TestCase):
    def test_exact_domains_only(self):
        for host in ["www.youtube.com", "i.ytimg.com", "rr1.googlevideo.com"]:
            self.assertTrue(egress.allowed(host))
        for host in ["youtube.com.evil.example", "evilgooglevideo.com", "127.0.0.1", "example.com"]:
            self.assertFalse(egress.allowed(host))

    def test_private_or_mixed_dns_rejected(self):
        for addresses in [["127.0.0.1"], ["10.0.0.1"], ["169.254.169.254"], ["8.8.8.8", "192.168.1.1"], ["100.64.0.1"]]:
            with patch.object(egress.socket, "getaddrinfo", return_value=[(2, 1, 6, "", (ip, 443)) for ip in addresses]):
                with self.assertRaises(ValueError):
                    egress.destinations("www.youtube.com")


if __name__ == "__main__":
    unittest.main()
