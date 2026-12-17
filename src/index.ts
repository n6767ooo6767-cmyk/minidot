export interface Env {
  DB: D1Database;
  JOBS: Queue;
  OPENROUTER_API_KEY: string;
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_WEBHOOK_SECRET: string;
  ALLOWED_TELEGRAM_USER_ID: string;
  GITHUB_TOKEN: string;
  GITHUB_REPO: string;
}
type ProposedFile = { path: string; content: string };
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8"}});
const SAFE_PATH=/^(src|docs|tests)\/[A-Za-z0-9._/-]+\.(ts|tsx|js|jsx|md|json|css|html)$/;
function validateFiles(value:unknown): ProposedFile[] {
  if(!Array.isArray(value)||value.length<1||value.length>5) throw new Error("AI must return 1-5 files");
  const seen=new Set<string>();
  return value.map((v:any)=>{
    if(!v||typeof v.path!=="string"||typeof v.content!=="string") throw new Error("Invalid file proposal");
    const path=v.path;
    if(path.startsWith("/")||path.includes("..")||path.includes("\\")||!SAFE_PATH.test(path)||path.includes(".env")||path.startsWith(".github/")) throw new Error("Blocked file path: "+path);
    if(seen.has(path)) throw new Error("Duplicate file path");
    if(v.content.length>20000) throw new Error("File too large");
    seen.add(path); return {path,content:v.content};
  });
}
async function tg(env:Env,method:string,body:unknown){
  const r=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/"+method,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
  const d:any=await r.json(); if(!r.ok||!d.ok) throw new Error("Telegram API error"); return d;
}
async function send(env:Env,chatId:number,text:string){await tg(env,"sendMessage",{chat_id:chatId,text:text.slice(0,3900),disable_web_page_preview:true});}
async function model(env:Env,messages:unknown[]){
  const r=await fetch("https://openrouter.ai/api/v1/chat/completions",{method:"POST",headers:{"authorization":"Bearer "+env.OPENROUTER_API_KEY,"content-type":"application/json","x-title":"MiniDot Developer"},body:JSON.stringify({model:"openrouter/free",messages,temperature:0.2,max_tokens:6000})});
  if(!r.ok) throw new Error("OpenRouter error "+r.status);
  const d:any=await r.json(); return d.choices?.[0]?.message?.content||"";
}
async function gh(env:Env,path:string,init:RequestInit={}){
  const r=await fetch("https://api.github.com"+path,{...init,headers:{"authorization":"Bearer "+env.GITHUB_TOKEN,"accept":"application/vnd.github+json","x-github-api-version":"2022-11-28","content-type":"application/json",...(init.headers||{})}});
  const body:any=await r.json().catch(()=>({}));
  if(!r.ok) throw new Error("GitHub API "+r.status+": "+(body.message||"request failed"));
  return body;
}
async function createDraft(env:Env,task:string){
  if(!env.GITHUB_TOKEN||!env.GITHUB_REPO) throw new Error("GitHub is not configured. Add GITHUB_TOKEN and GITHUB_REPO secrets.");
  const [owner,name]=env.GITHUB_REPO.split("/");
  if(!owner||!name||env.GITHUB_REPO.split("/").length!==2) throw new Error("GITHUB_REPO must be owner/name");
  const base="main";
  const ref=await gh(env,`/repos/${owner}/${name}/git/ref/heads/${base}`);
  const branch="minidot/task-"+Date.now();
  await gh(env,`/repos/${owner}/${name}/git/refs`,{method:"POST",body:JSON.stringify({ref:"refs/heads/"+branch,sha:ref.object.sha})});
  const prompt=[
    {role:"system",content:"You are MiniDot Developer. Propose a small, safe source-code change. Return ONLY valid JSON object {title:string,summary:string,files:[{path:string,content:string}]}. Maximum 5 files, each <=20000 chars. Only create/update files under src/, docs/, tests/ with extensions ts,tsx,js,jsx,md,json,css,html. Never edit workflows, package manifests, config, secrets, auth, deployment, or infrastructure. Do not include shell commands or claim tests passed. Keep the patch minimal."},
    {role:"user",content:"Repository: "+env.GITHUB_REPO+"\nTask: "+task+"\nReturn complete file contents for each changed file. No markdown fences."}
  ];
  const raw=await model(env,prompt);
  const parsed=JSON.parse(raw.replace(/^```(?:json)?\s*/,"").replace(/\s*```$/,""));
  const files=validateFiles(parsed.files);
  for(const file of files){
    let sha:string|undefined;
    try{const current=await gh(env,`/repos/${owner}/${name}/contents/${file.path}?ref=${base}`);sha=current.sha;}catch(e){}
    await gh(env,`/repos/${owner}/${name}/contents/${file.path}`,{method:"PUT",body:JSON.stringify({message:"MiniDot: "+String(parsed.title||"proposed code change").slice(0,60),content:btoa(unescape(encodeURIComponent(file.content))),branch,...(sha?{sha}:{})})});
  }
  const pr=await gh(env,`/repos/${owner}/${name}/pulls`,{method:"POST",body:JSON.stringify({title:String(parsed.title||"MiniDot code proposal").slice(0,120),head:branch,base,body:"## MiniDot proposal\n\n"+String(parsed.summary||"AI-generated change for review.")+"\n\n- Generated code is untrusted.\n- CI must pass before merge.\n- Review every change manually.\n- No deployment was performed."})});
  return {url:pr.html_url,number:pr.number,branch,files:files.map(f=>f.path)};
}
async function handleUpdate(update:any,env:Env){
  const m=update?.message;if(!m?.chat?.id||!m?.from?.id||typeof m.text!=="string")return;
  if(String(m.from.id)!==env.ALLOWED_TELEGRAM_USER_ID)return;
  const chatId=String(m.chat.id),text=m.text.trim().slice(0,3000);
  await env.DB.prepare("INSERT INTO chats(chat_id) VALUES(?) ON CONFLICT(chat_id) DO UPDATE SET updated_at=CURRENT_TIMESTAMP").bind(chatId).run();
  await env.DB.prepare("INSERT INTO messages(chat_id,role,content) VALUES(?,?,?)").bind(chatId,"user",text).run();
  if(text==="/start"||text==="/help"){await send(env,m.chat.id,"Привет! Я MiniDot Developer.\n\n/code <задача> — подготовить изменения кода и открыть Pull Request.\n/status — статус подключения.\n\nЯ не запускаю код в Worker и не публикую изменения без твоего подтверждения.");return;}
  if(text==="/status"){await send(env,m.chat.id,"MiniDot online. GitHub: "+(!!env.GITHUB_TOKEN&&!!env.GITHUB_REPO?"configured":"needs setup")+".");return;}
  if(text.startsWith("/code ")){
    const task=text.slice(6).trim();if(!task){await send(env,m.chat.id,"Напиши задачу после /code.");return;}
    await send(env,m.chat.id,"Принял задачу. Готовлю ограниченный patch и отдельный Pull Request…");
    try{const result=await createDraft(env,task);await send(env,m.chat.id,"Готово: создан Pull Request #"+result.number+"\n"+result.url+"\nФайлы: "+result.files.join(", ")+"\n\nПроверь изменения и CI. Ничего не объединено и не опубликовано.");}
    catch(e){await send(env,m.chat.id,"Не удалось подготовить PR: "+(e instanceof Error?e.message:"unknown error"));}
    return;
  }
  await send(env,m.chat.id,"Пока доступны /help, /status и /code <задача>.");
}
export default {
  async fetch(request:Request,env:Env):Promise<Response>{
    const url=new URL(request.url);
    if(request.method==="GET"&&url.pathname==="/health")return json({ok:true,service:"MiniDot Developer",githubConfigured:!!env.GITHUB_TOKEN&&!!env.GITHUB_REPO,codeExecution:"disabled-safe-by-default"});
    if(request.method==="POST"&&url.pathname==="/setup"){
      if(request.headers.get("authorization")!=="Bearer "+env.TELEGRAM_WEBHOOK_SECRET)return json({error:"unauthorized"},401);
      try {
        const r=await tg(env,"setWebhook",{url:url.origin+"/telegram",secret_token:env.TELEGRAM_WEBHOOK_SECRET,allowed_updates:["message"]});
        return json({ok:true,webhook:r.result});
      } catch(e) { return json({ok:false,error:e instanceof Error?e.message:"Telegram setup failed"},502); }
    }
    if(request.method==="POST"&&url.pathname==="/telegram"){
      if(request.headers.get("X-Telegram-Bot-Api-Secret-Token")!==env.TELEGRAM_WEBHOOK_SECRET)return json({error:"unauthorized"},401);
      await handleUpdate(await request.json(),env);return new Response("ok");
    }
    return json({service:"MiniDot Developer",status:"ready"});
  }
};
