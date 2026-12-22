import type {CurvePoint} from "../components/EquityCurve";
export type Coverage={source:string;symbol:string;start_utc:string;end_utc_exclusive:string;hours:number;ticks:number;counts:Record<"VERIFIED"|"REVIEWED_CLOSED"|"MISSING"|"EMPTY"|"NOT_FOUND"|"FAILED"|"CORRUPT",number>;complete:boolean;archive_sha256:string;unresolved_examples:string[]};
export type ResearchPeriod={label:string;start_utc:string;end_utc_exclusive:string;warmup_from_utc:string;status:string;data:Coverage;metrics:{totalTrades:number;wins:number;losses:number;breakeven:number;winRate:number|null;profitFactor:number|null;expectancy:number|null;netPnl:number;maxDrawdown:number;finalBalance:number;endingMarkedEquity:number;openAtEnd:boolean};curve:CurvePoint[];limitations:string[];trade_file_sha256:string;recent_trades:{direction:string;entry_ms:number;exit_ms:number;net_pnl:string;net_r:string;exit_reason:string}[]};
export type ResearchReport={kind:string;status:string;symbol:string;currency:string;strategy_revision:string;news_source:string|null;validation:string;config:{symbol:string;starting_balance:string;risk_pct:string;source_reviewed:boolean;specification_source:string};config_sha256:string;periods:ResearchPeriod[];limitations:string[]};
export type ResearchImport={kind:"report";data:ResearchReport}|{kind:"coverage";data:Coverage};
export function parseCoverage(data:unknown):Coverage;
export function parseResearchReport(data:unknown):ResearchReport;
export function parseResearchFile(text:string):ResearchImport;

export function researchStrategyName(revision:string):string;
