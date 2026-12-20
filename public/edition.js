// Desktop browser uses the unified offline-feature UI over local HTTP API.
// Android Lite builds replace SHIHETAN_AI / SHIHETAN_LITE at bundle time.
export const AI_ENABLED=typeof SHIHETAN_AI==='undefined'?false:SHIHETAN_AI;
export const LITE=typeof SHIHETAN_LITE==='undefined'?true:SHIHETAN_LITE;
export const REMOTE_API=typeof SHIHETAN_LITE==='undefined';
