#ifndef AUREON_CONTINUATION_HISTORY_MQH
#define AUREON_CONTINUATION_HISTORY_MQH
#property strict
// Series index 0 = CURRENT bar (only its time is used). Every other bar must be closed.
bool ContinuationHistoryValid(const MqlRates &rates[], int minimum, int seconds, datetime now)
{
   int n=ArraySize(rates);
   if(n<minimum || !ArrayGetAsSeries(rates) || rates[0].time>now ||
      rates[0].time!=rates[1].time+seconds || now-rates[0].time>=seconds) return false;
   for(int i=1;i<n;i++)
   {
      if(rates[i].time<=0 || rates[i].time+seconds>now || rates[i].time>=rates[i-1].time ||
         !MathIsValidNumber(rates[i].open) || !MathIsValidNumber(rates[i].high) ||
         !MathIsValidNumber(rates[i].low) || !MathIsValidNumber(rates[i].close) ||
         rates[i].low<=0 || rates[i].low>MathMin(rates[i].open,rates[i].close) ||
         rates[i].high<MathMax(rates[i].open,rates[i].close)) return false;
   }
   return true;
}
#endif
