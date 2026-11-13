import importlib.util
import unittest
from unittest.mock import patch
from pathlib import Path

spec = importlib.util.spec_from_file_location("egress", Path(__file__).with_name("egress.py"))
egress = importlib.util.module_from_spec(spec)
spec.loader.exec_module(egress)


class EgressTests(unittest.TestCase):
    def test_access_signing_keys_are_one_explicit_team_not_a_wildcard(self):
        self.assertIsNone(egress.access_jwks_host(None))
        self.assertEqual(egress.access_jwks_host("owner-team.cloudflareaccess.com"), "owner-team.cloudflareaccess.com")
        for value in ["*.cloudflareaccess.com", "https://owner-team.cloudflareaccess.com", "owner-team.cloudflareaccess.com.evil.example", "cloudflareaccess.com", "127.0.0.1"]:
            with self.assertRaises(ValueError):
                egress.access_jwks_host(value)
        with patch.object(egress, "AUTH_JWKS_HOST", "owner-team.cloudflareaccess.com"):
            self.assertTrue(egress.allowed("owner-team.cloudflareaccess.com"))
            self.assertFalse(egress.allowed("other-team.cloudflareaccess.com"))
        with patch.object(egress, "AUTH_JWKS_HOST", None):
            self.assertFalse(egress.allowed("owner-team.cloudflareaccess.com"))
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
    def test_threads_page_media_and_subtitle_destinations(self):
        for host in ["threads.com", "www.threads.com", "threads.net", "www.threads.net",
                     "scontent.cdninstagram.com", "instagram.fbcdn.net", "video.fbcdn.net"]:
            self.assertTrue(egress.allowed(host), host)
        for host in ["threads.com.evil.example", "evilthreads.com", "fbcdn.net.evil.example",
                     "evilfbcdn.net", "cdninstagram.com.evil.example", "localhost"]:
            self.assertFalse(egress.allowed(host), host)

    def test_linkedin_exact_destinations(self):
        for host in ["www.linkedin.com", "media.licdn.com", "dms.licdn.com"]:
            self.assertTrue(egress.allowed(host))
        for host in ["linkedin.com.evil.example", "evilmedia.licdn.com", "licdn.com", "www.linkedin.com:444", "127.0.0.1"]:
            self.assertFalse(egress.allowed(host))

    def test_private_or_mixed_dns_rejected(self):
        for addresses in [["127.0.0.1"], ["10.0.0.1"], ["169.254.169.254"], ["8.8.8.8", "192.168.1.1"], ["100.64.0.1"]]:
            with patch.object(egress.socket, "getaddrinfo", return_value=[(2, 1, 6, "", (ip, 443)) for ip in addresses]):
                with self.assertRaises(ValueError):
                    egress.destinations("www.youtube.com")


if __name__ == "__main__":
    unittest.main()
