export const WHISPER_LIMIT = 100;

// Each entry point verifies its own relationship before writing to the shared thread.
export function whisperScope(lease,contact,self=null) {
  return {p_lease:lease,p_request:contact.request_id ?? null,
    p_sender:self,p_target:contact.member_id ?? null};
}

export function hasMessage(lines,mine,messageId) {
  return messageId && lines.some(line=>line.mine===mine && line.messageId===messageId);
}

// A realtime delivery or a pending send can race the initial history query.
// Preserve pending object identities so an acknowledgement can still update them.
export function mergeWhispers(stored,live,sender,atStart=new Set()) {
  const lines=stored.map(row=>{
    const current=live.find(line=>line.messageId===row.messageId && line.mine===row.mine);
    if (current) {
      current.synced=true;
      return current;
    }
    return {...row,sender,at:new Date(row.at),archived:true};
  });
  for (const line of live) {
    // A new server page may have already aged out some of the cached lines.
    if (line.synced && atStart.has(line) && !line.pending) continue;
    if (!line.archived && !hasMessage(stored,line.mine,line.messageId)) lines.push(line);
  }
  return lines.slice(-WHISPER_LIMIT - Number(lines.some(line=>line.pending)));
}
