"""Run with: python -m pytest research/five-factor-backtest"""
import numpy as np
import pandas as pd
import pytest

import backtest as b


@pytest.fixture(scope="module")
def random_data():
    rng = np.random.default_rng(0)
    days = pd.bdate_range("2010-01-01", periods=2500)
    walk = lambda size: rng.normal(0, size, len(days)).cumsum()
    return pd.DataFrame({"eurusd": 1.2 * np.exp(walk(0.005)), "us2y": 3 + walk(0.04),
                         "eur2y": 2 + walk(0.03)}, index=days)


def test_signals_never_use_the_future(random_data):
    full, _ = b.signals(random_data)
    cut, _ = b.signals(random_data.iloc[:1500])
    pd.testing.assert_frame_equal(full.iloc[:1500], cut)


def test_entry_is_the_day_after_the_signal():
    d = pd.DataFrame({"eurusd": [1.0, 2.0] + [2.2] * 12, "us2y": 0.0, "eur2y": 0.0},
                     index=pd.bdate_range("2024-01-01", periods=14))
    _, gross, _ = b.one_trade(d, 0, 1, stop=0.1)
    assert gross == pytest.approx(1.0)      # 2.0 -> 2.2 is +10%, not 1.0 -> 2.2


def test_a_gap_loses_more_than_the_planned_risk():
    d = pd.DataFrame({"eurusd": [1.0, 1.0, 0.97] + [1.5] * 11, "us2y": 0.0, "eur2y": 0.0},
                     index=pd.bdate_range("2024-01-01", periods=14))
    exit_, gross, net = b.one_trade(d, 0, 1, stop=0.02)
    assert exit_ == 2 and gross == pytest.approx(-1.5) and net < gross


def test_long_euro_pays_carry_when_dollar_rates_are_higher():
    d = pd.DataFrame({"eurusd": 1.0, "us2y": 5.0, "eur2y": 2.0},
                     index=pd.bdate_range("2024-01-01", periods=14))
    assert b.one_trade(d, 0, 1, 0.02)[2] < b.one_trade(d, 0, -1, 0.02)[2]


def test_trades_do_not_overlap(random_data):
    sig, _ = b.signals(random_data)
    for variant in b.VARIANTS:
        t = b.run(random_data, sig, variant)
        assert len(t) >= 2      # B-fade trades about once every five years on noise
        assert (t["entry"].values[1:] > t["exit"].values[:-1]).all()


def test_no_edge_is_found_in_pure_noise(random_data):
    sig, _ = b.signals(random_data)
    t = b.run(random_data, sig, "A-fade")
    assert len(t) > 30
    assert b.summarise(t, 10)["p_one_sided"] > b.ALPHA
