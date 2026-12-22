"""Broker-fact journal. No order actions. IDs remain lossless decimal strings."""
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
import json

STRATEGIES = {"STRAT_01_FVG": "STRAT_01_LIQUIDITY_CHOCH_FVG",
              "STRAT_02_BR": "STRAT_02_BREAK_RETEST", "STRAT_03_BB": "STRAT_03_BREAKER_BLOCK"}
REASONS = {0: "Desktop terminal", 1: "Mobile terminal", 2: "Web terminal",
           3: "Expert advisor", 4: "Stop loss", 5: "Take profit", 6: "Stop out",
           7: "Rollover", 8: "Variation margin", 9: "Split", 10: "Corporate action"}
ZERO = Decimal(0)

def dec(value):
    v = Decimal(str(value))
    if not v.is_finite():
        raise ValueError("Non-finite broker value")
    return v

def utc(epoch):
    return datetime.fromtimestamp(int(epoch), tz=timezone.utc).isoformat()

def positive_id(value):
    s = str(value)
    if not s.isascii() or not s.isdecimal() or not 1 <= len(s) <= 20 or s[0] == "0":
        raise ValueError("Invalid broker ID")
    return s

def strategy(comment):
    return STRATEGIES.get(str(comment).split("@")[0], "UNCLASSIFIED")

def reconcile(identity, pid, deals, position, evidence, magic, currency, now, managed_hint=False):
    """One row per position identifier, not mutable position ticket. None = not ours."""
    pid = positive_id(pid)
    deals = list(deals or [])
    if not managed_hint and not any(int(d.magic) == magic for d in deals):
        return None
    row = dict(identity, position_id=pid, symbol=str(getattr(position, "symbol", "") or
               next((d.symbol for d in deals if getattr(d, "symbol", "")), "UNKNOWN")),
               strategy_id="UNCLASSIFIED", revision="UNKNOWN", direction=None,
               status="INCOMPLETE", currency=currency, opened_at_utc=None, closed_at_utc=None,
               lots=None, remaining_lots=None, entry_price=None, exit_price=None, pnl=None,
               pnl_r=None, initial_risk=None, facts={}, updated_at_utc=now.isoformat())
    def fail(reason):
        row["facts"] = {"issue": reason}
        return row
    try:
        if not deals or len(deals) > 500:
            return fail("Missing or oversized position deal history")
        unique = {}
        for d in deals:
            if positive_id(d.position_id) != pid:
                return fail("Broker position identity mismatch")
            key = positive_id(d.ticket)
            if key in unique and unique[key] != d:
                return fail("Conflicting duplicate broker deal")
            unique[key] = d
        deals = sorted(unique.values(), key=lambda d: (getattr(d, "time_msc", int(d.time)*1000), int(d.ticket)))
        trade = [d for d in deals if int(d.type) in (0, 1)]
        entries = [d for d in trade if int(d.entry) == 0]
        exits = [d for d in trade if int(d.entry) in (1, 3)]
        if not entries or any(int(d.magic) != magic for d in entries):
            return fail("Missing initial entry or mixed ownership")
        if len(entries) + len(exits) != len(trade):
            return fail("Netting reversal or unsupported entry type")
        side = int(entries[0].type)
        sym = entries[0].symbol
        if any(d.symbol != sym or int(d.type) != side for d in entries) or any(d.symbol != sym or int(d.type) == side for d in exits):
            return fail("Mixed instrument or direction")
        running = ZERO
        for d in trade:
            vol = dec(d.volume)
            if vol <= 0 or dec(d.price) <= 0:
                return fail("Invalid fill quantity or price")
            running += vol if int(d.entry) == 0 else -vol
            if running < 0:
                return fail("Exit volume exceeds entries")
        ins = sum((dec(d.volume) for d in entries), ZERO)
        outs = sum((dec(d.volume) for d in exits), ZERO)
        if position is None and running != 0:
            return fail("Position absent but exit volume is incomplete")
        if position is not None and (positive_id(position.identifier)!=pid or dec(position.volume)!=running or running<=0 or position.symbol!=sym or int(position.type)!=side):
            return fail("Current position does not reconcile to broker history")
        # Reject canceled deal types and unknown non-trade volume changes. Linked zero-volume cash entries are included.
        if any(int(d.type) in (13,14) or (int(d.type) not in (0,1) and dec(d.volume)!=0) for d in deals):
            return fail("Canceled or unsupported linked deal")
        totals = {k: sum((dec(getattr(d,k)) for d in deals), ZERO) for k in ("profit","commission","swap","fee")}
        net = sum(totals.values(), ZERO)
        ids = {strategy(d.comment) for d in entries}
        strat = next(iter(ids)) if len(ids)==1 else "UNCLASSIFIED"
        matched = []
        for d in entries:
            e = evidence.get(str(d.ticket))
            if not isinstance(e,dict):
                continue
            try:
                valid = (e.get("position_id")==pid and e.get("deal_id")==str(d.ticket) and e.get("order_id")==str(d.order)
                and e.get("symbol")==sym and e.get("strategy_id")==strat and e.get("currency")==currency
                and e.get("direction")==("LONG" if side==0 else "SHORT")
                and dec(e.get("filled_volume"))==dec(d.volume) and dec(e.get("filled_price"))==dec(d.price)
                and e.get("revision") in {"STRAT_01_LIQUIDITY_CHOCH_FVG":("FVG_V3",),"STRAT_02_BREAK_RETEST":("BREAK_RETEST_V1","BREAK_RETEST_V2"),"STRAT_03_BREAKER_BLOCK":("BREAKER_BLOCK_V1","BREAKER_BLOCK_V2")}.get(strat,())
                and dec(e.get("initial_risk"))>0 and dec(e.get("stop"))>0
                and ((side==0 and dec(e["stop"])<dec(d.price)) or (side==1 and dec(e["stop"])>dec(d.price))))
            except (ValueError, TypeError, InvalidOperation, KeyError):
                valid=False
            if valid: matched.append(e)
        complete = len(matched)==len(entries) and len({e["revision"] for e in matched})==1
        risk = sum((dec(e["initial_risk"]) for e in matched),ZERO) if complete else None
        closed = position is None
        row.update(symbol=sym, strategy_id=strat, revision=matched[0]["revision"] if complete else "UNKNOWN",
                   direction="LONG" if side==0 else "SHORT", status="CLOSED" if closed else "OPEN",
                   opened_at_utc=utc(entries[0].time), closed_at_utc=utc(exits[-1].time) if closed else None,
                   lots=str(ins), remaining_lots=str(running),
                   entry_price=str(sum((dec(d.price)*dec(d.volume) for d in entries),ZERO)/ins),
                   exit_price=str(sum((dec(d.price)*dec(d.volume) for d in exits),ZERO)/outs) if outs else None,
                   pnl=str(net), initial_risk=str(risk) if risk else None,
                   pnl_r=str(net/risk) if risk and closed else None,
                   facts={**{k:str(v) for k,v in totals.items()},
                          "floating_pnl":str(dec(position.profit)) if position is not None else None,
                          "exit_reasons":sorted({REASONS.get(int(d.reason),"Unknown broker reason") for d in exits}),
                          "entry_count":len(entries),"exit_count":len(exits),
                          "evidence_count":len(matched), "entry_evidence":matched[:20],
                          "fills":[{"deal_id":str(d.ticket),"order_id":str(d.order),"entry":int(d.entry),
                                    "time_utc":utc(d.time),"volume":str(d.volume),"price":str(d.price),
                                    "profit":str(d.profit),"reason":REASONS.get(int(d.reason),"Unknown broker reason")} for d in trade[:100]],
                          "fills_truncated":len(trade)>100})
        return row
    except (ValueError, TypeError, AttributeError, InvalidOperation, OverflowError, IndexError):
        return fail("Invalid or incomplete broker fields / evidence")

class JournalSync:
    """Bounded, repeated 90-day discovery; process at most 20 positions per poll."""
    def __init__(self):
        self.key = None
        self.pending = []
        self.next_scan = 0
        self.incomplete = 0
        self.started = None
        self.known = set()
        self.row_hash = {}
        self.hints = set()
    def run(self, mt5, request, folder, identity, magic, currency, now):
        key = tuple(identity.values())
        if self.key != key:
            self.__init__()
            self.key = key
        if not currency or len(currency)>12:
            raise RuntimeError("Broker account currency unavailable")
        def bound():
            a=mt5.account_info()
            if a is None or int(a.login)!=identity["account_login"] or a.server!=identity["account_server"] or int(a.trade_mode)!=0:
                raise RuntimeError("Journal demo binding changed")
        def upsert(table, rows, conflict, immutable=False):
            bound()
            request("POST",table+"?on_conflict="+conflict,rows,
                    prefer="resolution="+("ignore-duplicates" if immutable else "merge-duplicates")+",return=minimal")
        def status(state, message):
            upsert("aureon_journal_sync",[dict(identity,status=state,currency=currency,
                history_from_utc=(self.started-timedelta(days=90)).isoformat(),
                history_through_utc=self.started.isoformat() if state=="SYNCED" else None,
                updated_at_utc=now.isoformat(),pending=len(self.pending),incomplete=self.incomplete,message=message)],"profile_id")
        bound()
        # Unique per-deal files: only remove after immutable upload succeeds.
        late=set()
        for f in list(folder.glob("aureon_entry_*.json"))[:20]:
            try:
                if f.stat().st_size>65536: continue
                e=json.loads(f.read_text(encoding="utf-8-sig"))
                if any(e.get(k)!=v for k,v in identity.items()): continue
                did,pid=positive_id(e["deal_id"]),positive_id(e["position_id"])
                if f.name!="aureon_entry_"+identity["profile_id"]+"_"+did+".json": continue
            except (OSError, ValueError, KeyError, TypeError): continue
            upsert("aureon_journal_evidence",[dict(identity,deal_id=did,position_id=pid,evidence=e)],"profile_id,deal_id",True)
            late.add(int(pid))
            try: f.unlink()
            except OSError: pass
        if not self.pending and (now.timestamp()>=self.next_scan or late):
            self.started=now
            self.incomplete=0
            status("PARTIAL","Discovering broker history")
            history=mt5.history_deals_get(now-timedelta(days=90),now+timedelta(seconds=1))
            positions=mt5.positions_get()
            if history is None or positions is None:
                status("ERROR","Broker history or open positions unavailable")
                return
            # Revalidate every previously stored row in the bounded window, including closed rows
            # if broker history was subsequently unavailable. Never count an old row as fresh by omission.
            cutoff=(now-timedelta(days=90)).isoformat()
            from urllib.parse import urlencode
            query=urlencode({"profile_id":"eq."+identity["profile_id"],"select":"profile_id,account_login,account_server,position_id,status",
                             "or":"(closed_at_utc.gte."+cutoff+",closed_at_utc.is.null)","limit":"1001"})
            old=request("GET","aureon_journal_positions?"+query)
            if not isinstance(old,list) or len(old)>1000 or any(any(x.get(k)!=v for k,v in identity.items()) for x in old):
                raise RuntimeError("Stored journal identity or bounded history invalid")
            self.known={int(positive_id(x["position_id"])) for x in old}
            # Include manual exits even if magic is zero; ownership is checked using full entry history.
            candidates={int(d.position_id) for d in history if int(d.position_id)>0}
            candidates.update(int(p.identifier) for p in positions if int(p.magic)==magic)
            self.hints={int(d.position_id) for d in history if int(d.position_id)>0 and int(d.magic)==magic}
            candidates.update(self.known)
            candidates.update(late)
            if len(candidates)>1000:
                status("ERROR","History exceeds bounded 1,000-position discovery; narrower backfill required")
                return
            self.pending=sorted(candidates)
            self.next_scan=now.timestamp()+300
            status("PARTIAL" if self.pending else "SYNCED","Reconciling broker position histories" if self.pending else "Broker discovery complete")
        elif late:
            self.pending=sorted(set(self.pending)|late)
        if self.started is None or not self.pending:
            return
        positions=mt5.positions_get()
        if positions is None:
            status("ERROR","Broker open positions unavailable")
            return
        current={int(p.identifier):p for p in positions}
        batch=self.pending[:20]
        for pid in batch:
            bound()
            deals=mt5.history_deals_get(position=pid)
            if deals is None:
                if pid not in self.known and pid not in self.hints and not (pid in current and int(current[pid].magic)==magic): self.incomplete+=1
                # Never leave previously verified row counted as closed after a failed reconciliation.
                if pid not in self.known and pid not in self.hints and not (pid in current and int(current[pid].magic)==magic):
                    continue
            p=current.get(pid)
            managed=pid in self.known or pid in self.hints or bool(p is not None and int(p.magic)==magic)
            if not managed and not any(int(d.magic)==magic for d in (deals or [])):
                continue
            ev=request("GET",f"aureon_journal_evidence?profile_id=eq.{identity['profile_id']}&position_id=eq.{pid}&select=*")
            if not isinstance(ev,list) or any(any(x.get(k)!=v for k,v in identity.items()) or x.get("position_id")!=str(pid) for x in ev):
                raise RuntimeError("Journal evidence identity mismatch")
            row=reconcile(identity,pid,deals,p,{x["deal_id"]:x["evidence"] for x in ev},magic,currency,now,managed)
            if row:
                self.known.add(pid)
                if row["status"]=="INCOMPLETE": self.incomplete+=1
                fingerprint=json.dumps({k:v for k,v in row.items() if k!="updated_at_utc"},sort_keys=True)
                if self.row_hash.get(pid)!=fingerprint:
                    upsert("aureon_journal_positions",[row],"profile_id,position_id")
                    self.row_hash[pid]=fingerprint
        self.pending=self.pending[len(batch):]
        status("PARTIAL" if self.pending or self.incomplete else "SYNCED",
               "Reconciling broker position histories" if self.pending else "Incomplete broker history or evidence" if self.incomplete else "Broker discovery complete")
