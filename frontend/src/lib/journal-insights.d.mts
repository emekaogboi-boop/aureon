import type {JournalRow,Summary,Cohort,JournalAnswer} from "./journal-types";
export const MIN_FVG_SAMPLE:number;
export const FVG:string;
export function finite(v:unknown):boolean;
export function verifiedClosed(rows:JournalRow[]):JournalRow[];
export function summarize(rows:JournalRow[]):Summary;
export function groupSetups(rows:JournalRow[],mode?:string):Cohort[];
export function explainTrade(row:JournalRow):string[];
export function answerJournal(question:string,rows:JournalRow[],complete:boolean):JournalAnswer;
