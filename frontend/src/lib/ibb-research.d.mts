export type MetricRow={trades:number;wins:number;losses:number;win_rate_percent:number|null;ending_equity:number|null;return_percent:number|null;max_daily_close_drawdown_percent:number|null;profit_factor:number|null};
export type IbbReport={sessions:number;date_range:[string,string];source_sha256:string;assumptions:string[];
 stress:Array<MetricRow&{mode:string;starting_equity:number;slippage_per_side:number;yearly:Array<MetricRow&{year:string}>}>;
 baseline:Array<MetricRow&{case:string;starting_equity:number;slippage_per_side:number}>;
 extensions:Array<{side:string;break_type:string;extension:number;break_sessions:number;hit_sessions:number;hit_rate_percent:number}>};
export function validIbbReport(report:unknown):report is IbbReport;
export function ibbGET(req:Request):Promise<Response>;
