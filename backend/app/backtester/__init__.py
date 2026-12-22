"""Lazy legacy exports keep the dependency-free tick research CLI isolated."""
from importlib import import_module

_EXPORTS={
    "BacktestEngine":"engine","BacktestResult":"engine","CandleFrame":"engine",
    "PerformanceMetrics":"metrics","compute_metrics":"metrics",
    "WalkForwardEngine":"walk_forward","AutopsyRecorder":"autopsy_recorder",
}
__all__=list(_EXPORTS)

def __getattr__(name):
    if name not in _EXPORTS:raise AttributeError(name)
    value=getattr(import_module(f"{__name__}.{_EXPORTS[name]}"),name)
    globals()[name]=value
    return value
