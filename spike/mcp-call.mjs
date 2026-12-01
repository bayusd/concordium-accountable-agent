// Minimal MCP JSON-RPC caller for the Concordium Agent Registry MCP service.
const ENDPOINT = 'https://agent-registry-mcp.concordium.com/mcp';
export async function mcpCall(name, args){
  const res = await fetch(ENDPOINT, { method:'POST', headers:{'Content-Type':'application/json','Accept':'application/json, text/event-stream'}, body: JSON.stringify({jsonrpc:'2.0', id: Date.now()%100000, method:'tools/call', params:{name, arguments: args}}) });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { const line = text.split('\n').find(l=>l.startsWith('data:')); data = JSON.parse(line.slice(5)); }
  if (data.error) throw new Error('MCP error: '+JSON.stringify(data.error).slice(0,400));
  const content = data.result?.content ?? [];
  const txt = content.map(c=>c.text??'').join('');
  try { return JSON.parse(txt); } catch { return txt; }
}
