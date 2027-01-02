import type {JournalRow} from "./journal-types";
export type CalendarTotal={count:number;net:number|null;currency:string|null;wins:number;losses:number};
export type CalendarDay=CalendarTotal&{key:string;day:number;rows:JournalRow[]};
export type CalendarWeek=CalendarTotal&{days:(CalendarDay|null)[]};
export function monthBounds(month:string):{start:string;end:string}|null;
export function shiftMonth(month:string,offset:number):string;
export function calendarWeeks(month:string,rows:JournalRow[]):CalendarWeek[];
export function calendarTotal(rows:JournalRow[]):CalendarTotal;
