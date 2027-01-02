// Strict allowlist: account registration cannot modify ownership, execution release,
// or an existing identity. The database independently enforces the same boundary.
export function parseRegistration(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const keys = ["action","label","category","mt5_login","mt5_server","planned_account_size"];
  if (Object.keys(input).length !== keys.length || !keys.every(k=>Object.hasOwn(input,k))) return null;
  const {action,label,category,mt5_login,mt5_server,planned_account_size}=input;
  if(action!=="create"||typeof label!=="string"||label.trim().length<1||label.trim().length>100||/[\u0000-\u001f\u007f]/.test(label)||
    !["PERSONAL_DEMO","PERSONAL_LIVE","PROP_EVALUATION","PROP_FUNDED"].includes(category)||
    !Number.isSafeInteger(mt5_login)||mt5_login<1||typeof mt5_server!=="string"||!/^[A-Za-z0-9_. -]{1,100}$/.test(mt5_server)||!mt5_server.trim()||mt5_server!==mt5_server.trim()||
    typeof planned_account_size!=="number"||!Number.isFinite(planned_account_size)||planned_account_size<.01||planned_account_size>1e12||Number(planned_account_size.toFixed(2))!==planned_account_size)return null;
  return {p_label:label.trim(),p_category:category,p_mt5_login:mt5_login,p_mt5_server:mt5_server,p_planned_account_size:planned_account_size};
}
