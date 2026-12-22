"""Keep pure research references importable without optional legacy dependencies."""
from importlib import import_module
__all__=["calculate_atr","detect_swing_points","determine_m15_bias","detect_liquidity_sweep","detect_choch_and_displacement"]
def __getattr__(name):
    if name not in __all__:raise AttributeError(name)
    value=getattr(import_module(f"{__name__}.structure"),name)
    globals()[name]=value
    return value
