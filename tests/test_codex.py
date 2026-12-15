import unittest

from usage_monitor_for_claude.codex import entries


class CodexLimitsTest(unittest.TestCase):
    def test_windows_are_identified_by_duration(self):
        bars = entries({
            'primary': {'usedPercent': 82, 'windowDurationMins': 10080},
            'secondary': {'usedPercent': 0, 'windowDurationMins': 300, 'resetsAt': 1800000000},
        })
        self.assertEqual([bar['key'] for bar in bars], ['five_hour', 'seven_day'])
        self.assertEqual([bar['pct_text'] for bar in bars], ['0%', '82%'])
        self.assertTrue(bars[0]['reset_at'].endswith('+00:00'))
        self.assertEqual(bars[1]['reset_at'], '')

    def test_unknown_limits_are_not_shown_as_zero(self):
        self.assertEqual(entries({'primary': None, 'secondary': {'usedPercent': 15}}), [])
        self.assertEqual(entries({'primary': {'windowDurationMins': 300}}), [])
