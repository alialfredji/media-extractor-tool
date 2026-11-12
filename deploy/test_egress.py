import importlib.util
import unittest
from unittest.mock import patch
from pathlib import Path

spec = importlib.util.spec_from_file_location("egress", Path(__file__).with_name("egress.py"))
egress = importlib.util.module_from_spec(spec)
spec.loader.exec_module(egress)


class EgressTests(unittest.TestCase):
    def test_matches_the_local_guard_for_transition_and_special_addresses(self):
        for value in ["192.0.0.9", "2002:7f00:1::", "2001::1", "2001:20::1", "::ffff:127.0.0.1"]:
            self.assertFalse(egress.public_address(value))
        for value in ["8.8.8.8", "2606:4700:4700::1111"]:
            self.assertTrue(egress.public_address(value))
    def test_exact_domains_only(self):
        for host in ["www.youtube.com", "i.ytimg.com", "rr1.googlevideo.com"]:
            self.assertTrue(egress.allowed(host))
        for host in ["youtube.com.evil.example", "evilgooglevideo.com", "127.0.0.1", "example.com"]:
            self.assertFalse(egress.allowed(host))

    def test_tiktok_destinations_match_package_boundary(self):
        for host in ["www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com",
                     "p16-common-sign.tiktokcdn-eu.com", "v16-webapp-prime.tiktok.com",
                     "a.tiktokcdn.com", "a.tiktokcdn-us.com", "a.tiktokv.com"]:
            self.assertTrue(egress.allowed(host), host)
        for host in ["evil.tiktok.com", "tiktok.com.evil.example", "evil-tiktokcdn.com",
                     "v16-webapp-prime.tiktok.com.evil.example", "v16-webapp-prime.evil.tiktok.com"]:
            self.assertFalse(egress.allowed(host), host)

    def test_private_or_mixed_dns_rejected(self):
        for addresses in [["127.0.0.1"], ["10.0.0.1"], ["169.254.169.254"], ["8.8.8.8", "192.168.1.1"], ["100.64.0.1"]]:
            with patch.object(egress.socket, "getaddrinfo", return_value=[(2, 1, 6, "", (ip, 443)) for ip in addresses]):
                with self.assertRaises(ValueError):
                    egress.destinations("www.youtube.com")


if __name__ == "__main__":
    unittest.main()
