"""Run with: python -m pytest research/forecast-log"""
import subprocess
from io import StringIO

import numpy as np
import pandas as pd
import pytest

import score as s

HEADER = "id,made_on,instrument,above,resolves_on,probability,reason\n"


@pytest.fixture
def rates():
    """Made-up rates: EUR/USD wobbles around 1.10, then sits at 1.20 from June 2024."""
    days = pd.bdate_range("2024-01-01", "2024-07-31")
    eurusd = np.where(days < "2024-06-01", 1.10 + 0.005 * (np.arange(len(days)) % 2), 1.20)
    return pd.DataFrame({"EUR": 1 / eurusd, "USD": 1.0}, index=days)


def log(rows):
    return s.read_log(StringIO(HEADER + rows))


def test_scores_a_correct_call(rates):
    out = s.score(log("a,2024-05-01,EURUSD,1.15,2024-06-15,0.8,x"), rates).iloc[0]
    assert out["outcome"] == 1                       # 15 June 2024 is a Saturday: rolls to Monday
    assert out["brier"] == pytest.approx(0.04)       # (0.8 - 1)^2


def test_future_calls_stay_open(rates):
    assert s.score(log("a,2024-07-01,EURUSD,1.15,2024-12-15,0.8,x"), rates).iloc[0]["status"] == "open"


def test_random_walk_ignores_rates_after_the_call(rates):
    series = s.price(rates, "EURUSD")
    args = (pd.Timestamp("2024-05-01"), 1.12, pd.Timestamp("2024-06-15"))
    changed = series.copy()
    changed["2024-05-01":] = 9.0
    assert s.random_walk_probability(series, *args) == s.random_walk_probability(changed, *args)


@pytest.mark.parametrize("row", [
    "a,2024-05-01,EURUSD,1.1,2024-06-15,80,x",       # percent, not a fraction
    "a,2024-05-01,EURUSD,1.1,2024-04-15,0.8,x",      # resolves before it was made
    "a,2024-05-01,EURXXX,1.1,2024-06-15,0.8,x",      # unknown currency
    "a,2024-05-01,EURUSD,1.1,2024-06-15,0.8,",       # no reason
])
def test_bad_rows_are_rejected(rates, row):
    with pytest.raises(SystemExit):
        s.validate(log(row), rates)


def test_git_audit_catches_cheating(tmp_path):
    path = tmp_path / "forecasts.csv"

    def commit(text, day):
        path.write_text(HEADER + text)
        env = {"GIT_COMMITTER_DATE": f"{day}T12:00:00Z", "GIT_AUTHOR_DATE": f"{day}T12:00:00Z"}
        who = ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false"]
        subprocess.run(["git", "add", "."], cwd=tmp_path, check=True)
        subprocess.run(["git", *who, "commit", "-qm", "x"], cwd=tmp_path, check=True,
                       env={**__import__("os").environ, **env})

    subprocess.run(["git", "init", "-q"], cwd=tmp_path, check=True)
    row = "{},2024-05-01,EURUSD,1.1,2024-06-15,{},x\n"
    commit(row.format("honest", 0.6) + row.format("edited", 0.6) + row.format("gone", 0.6), "2024-05-01")
    commit(row.format("honest", 0.6) + row.format("edited", 0.9) + row.format("late", 0.9), "2024-06-20")
    assert s.audit(path) == {"edited": "edited", "gone": "deleted", "late": "backdated"}
