import type { AccountProfile } from "./supabase";
export type Numeric = number | string | null;
export type EntryEvidence = {deal_id:string;order_id:string;revision:string;stop:Numeric;take_profit:Numeric;filled_price:Numeric;filled_volume:Numeric;initial_risk:Numeric;trace?:{stage:string;criteria?:{id:string;label:string;state:string;detail:string}[]};fvg?:{low:Numeric;high:Numeric;midpoint:Numeric;atr:Numeric}};
export type JournalRow = {
  position_id:string;symbol:string;strategy_id:string;revision:string;direction:string|null;
  status:"OPEN"|"CLOSED"|"INCOMPLETE";currency:string;opened_at_utc:string|null;closed_at_utc:string|null;
  lots:Numeric;remaining_lots:Numeric;entry_price:Numeric;exit_price:Numeric;pnl:Numeric;pnl_r:Numeric;initial_risk:Numeric;
  facts:{issue?:string;profit?:Numeric;commission?:Numeric;swap?:Numeric;fee?:Numeric;floating_pnl?:Numeric;exit_reasons?:string[];entry_evidence?:EntryEvidence[];entry_count?:number;exit_count?:number;fills_truncated?:boolean;fills?:{deal_id:string;entry:number;time_utc:string;volume:Numeric;price:Numeric;profit:Numeric;reason:string}[]};
};
export type JournalData={account:AccountProfile;rows:JournalRow[];days:number;complete:boolean;truncated:boolean;sync:null|{status:string;currency:string;history_through_utc:string|null;history_from_utc:string;updated_at_utc:string;message:string;pending:number;incomplete:number}};
export type Summary={closed:number;wins:number;losses:number;flat:number;winRate:number|null;net:number|null;currency:string|null;rCount:number;meanR:number|null};
export type Cohort=Summary&{name:string;eligible:boolean};
export type JournalAnswer={title:string;lines:string[];groups:Cohort[]};
