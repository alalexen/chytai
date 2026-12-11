"""Unit tests for activity validation and statistics (no PostgreSQL required)."""

import unittest
from datetime import date, datetime, timedelta

from backend.activity import validate_activity
from backend.stats import build_stats

TODAY = date(2026, 12, 11)


def at(days_ago, hour=12):
    """A local-time moment `days_ago` days before TODAY."""
    return datetime.combine(TODAY - timedelta(days=days_ago), datetime.min.time()).replace(hour=hour).astimezone()


class ActivityValidationTests(unittest.TestCase):
    def test_accepts_time_and_words(self):
        self.assertEqual(
            validate_activity({"mode": "read", "seconds": 60, "words": 120, "chars": 700, "scanned": 5}),
            {"mode": "read", "seconds": 60, "words": 120, "chars": 700, "scanned": 5},
        )

    def test_rejects_bad_input(self):
        for payload in (
            {"mode": "other", "seconds": 5},
            {"mode": "read"},
            {"mode": "read", "seconds": -1},
            {"mode": "read", "seconds": 5000},
            {"mode": "read", "seconds": 1.5},
            {"mode": "read", "seconds": True},
        ):
            with self.assertRaises(ValueError, msg=payload):
                validate_activity(payload)


class BuildStatsTests(unittest.TestCase):
    def test_sums_per_day_and_fills_empty_days(self):
        stats = build_stats(
            activity=[("read", at(0), 600, 500, 3100, 400), ("study", at(0, 18), 120, 0, 0, 0), ("trainer", at(2), 90, 0, 0, 0)],
            reviews=[(at(0), "good"), (at(0, 13), "again")],
            created=[at(0), at(1)],
            today=TODAY,
            days=3,
        )
        today, yesterday, two_days = stats["days"][2], stats["days"][1], stats["days"][0]
        self.assertEqual(today["date"], "2026-12-11")
        self.assertEqual((today["read_seconds"], today["study_seconds"], today["words_read"]), (600, 120, 500))
        self.assertEqual((today["chars_read"], today["chars_scanned"]), (3100, 400))
        self.assertEqual((today["reviews"], today["new_words"]), (2, 1))
        self.assertEqual(yesterday["new_words"], 1)
        self.assertEqual(two_days["trainer_seconds"], 90)

    def test_typed_in_pages_fill_the_series_and_count_as_activity(self):
        stats = build_stats([], [], [], TODAY, 3, pages={TODAY: 5, TODAY - timedelta(days=1): 2})
        self.assertEqual([day["pages"] for day in stats["days"]], [0, 2, 5])
        self.assertEqual(stats["streak"], 2)

    def test_streak_counts_consecutive_days_and_may_start_yesterday(self):
        activity = [("read", at(d), 60, 0, 0, 0) for d in (1, 2, 3, 5)]
        self.assertEqual(build_stats(activity, [], [], TODAY, 7)["streak"], 3)
        activity.append(("read", at(0), 60, 0, 0, 0))
        self.assertEqual(build_stats(activity, [], [], TODAY, 7)["streak"], 4)

    def test_no_activity_means_no_streak_and_no_retention(self):
        stats = build_stats([], [], [], TODAY, 7)
        self.assertEqual((stats["streak"], stats["retention"]), (0, None))
        self.assertEqual(len(stats["days"]), 7)

    def test_retention_is_the_share_of_good_and_easy_in_30_days(self):
        reviews = [(at(1), "good"), (at(1), "easy"), (at(2), "hard"), (at(3), "again"), (at(40), "again")]
        self.assertEqual(build_stats([], reviews, [], TODAY, 7)["retention"], 50)


if __name__ == "__main__":
    unittest.main()
