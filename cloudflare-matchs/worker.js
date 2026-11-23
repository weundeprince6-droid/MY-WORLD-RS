// Matchs en direct pour Lecteur Pro : lit la liste publique de Kooralive et trouve l'adresse du lecteur vidéo seul,
// afin d'afficher uniquement la vidéo en plein écran (sans les menus et bandeaux du site).
// Aucune donnée personnelle, aucun secret. Seules les adresses de la liste Kooralive sont acceptées.
const SITE = "https://kooralive.la/";
const DAYS = { yesterday: "matches-yesterday", today: "matches-today", tomorrow: "matches-tomorrow" };
const PAGE_HOSTS = /(^|\.)(pinkshooters\.com|kooralive\.la)$/i;

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml", "Accept-Language": "ar,fr;q=0.8,en;q=0.6"
};
const reply = (data, status = 200, ttl = 0) => new Response(JSON.stringify(data), { status, headers: {
  "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*",
  "Cache-Control": ttl ? "public, max-age=" + ttl : "no-store" } });

const decode = (s) => String(s || "").replace(/<[^>]*>/g, "").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
  .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&apos;|&#039;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
const firstMatch = (re, s) => { const m = re.exec(s); return m ? m[1] : ""; };
const safeUrl = (u, hostRe) => { try { const x = new URL(u); return x.protocol === "https:" && (!hostRe || hostRe.test(x.hostname)) ? x.href : ""; } catch (e) { return ""; } };
const beinSlug = (name) => {
  const n = String(name || "").toLowerCase();
  if (!/bein/.test(n)) return "";
  const num = (n.match(/(\d+)/) || [])[1];
  return num ? "bein-sports-" + (/xtra/.test(n) ? "xtra" : "hd") + "-" + num : "";
};
const slugOf = (u) => { try { return new URL(u).pathname.split("/").filter(Boolean).pop() || ""; } catch (e) { return ""; } };

// Statut du match : priorité aux classes explicites de Kooralive, puis au libellé du match.
function classifyStatus(classes, state) {
  const c = String(classes || "").toLowerCase();
  const s = String(state || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const all = c + " " + s;
  if (/not-started|not started|upcoming|scheduled|pas commence|a venir|لم تبدأ|لم يبدا|لم تبدأ بعد|لم يبدأ بعد/.test(all)) return "upcoming";
  if (/finish|ended|full[ -]?time|\bft\b|termine|fin du match|انتهت|نهاية المباراة/.test(all)) return "finished";
  if ((/live|started(?!\w)|playing|in[ -]?play/.test(c) && !/not-started/.test(c)) ||
      /en direct|live|in[ -]?play|playing|1st half|2nd half|first half|second half|half[ -]?time|mi-temps|premiere mi-temps|deuxieme mi-temps|مباشر|الشوط|استراحة|جارية|بدأت|انطلقت/.test(s)) return "live";
  return "upcoming";
}

// La page peut arriver « compressée » (guillemets retirés : class=TM_Name) : on accepte les deux écritures.
const CL = (n) => 'class=["\']?' + n + '["\']?(?:\\s[^>]*)?>';
const textOf = (re, s) => decode(firstMatch(re, s));

export function parseMatches(html) {
  const out = [];
  for (const part of html.split(/<div class=["']?AY_Match/).slice(1)) {
    const cls = firstMatch(/^([^"'>]*)/, part);
    const team = (n) => {
      const st = new RegExp(CL("MT_Team TM" + n)).exec(part);
      if (!st) return { name: "", logo: "" };
      const rest = part.slice(st.index + st[0].length);
      const end = rest.search(/class=["']?(?:MT_Data|MT_Team)/);
      const blk = end < 0 ? rest : rest.slice(0, end);
      const img = firstMatch(/\bsrc=["']?(https?:[^"'\s>]+)/, blk) || firstMatch(/data-src=["']?(https?:[^"'\s>]+)/, blk);
      return { name: textOf(new RegExp(CL("TM_Name") + "([\\s\\S]*?)</div>"), blk), logo: safeUrl(img) };
    };
    const info = [...part.matchAll(/<li><span>([\s\S]*?)<\/span><\/li>/g)].map(m => decode(m[1]));
    const a = /<a href=["']?([^"'\s>]+)["']?[^>]*>\s*<div class=["']?MT_Mask/.exec(part);
    let link = a ? safeUrl(decode(a[1]), PAGE_HOSTS) : "";
    const t1 = team(1), t2 = team(2);
    if (!t1.name || !t2.name) continue;
    if (!slugOf(link)) { // pas de lien précis : on déduit la chaîne beIN à partir de son nom
      const slug = beinSlug(info[0]);
      link = slug ? "https://22.pinkshooters.com/" + slug : "";
    }
    const goals = [...part.matchAll(new RegExp(CL("RS-goals") + "(\\d*)<", "g"))].map(m => m[1]);
    out.push({
      home: t1.name, homeLogo: t1.logo, away: t2.name, awayLogo: t2.logo,
      time: textOf(new RegExp(CL("MT_Time") + "([\\s\\S]*?)</span>"), part),
      homeGoals: goals[0] || "", awayGoals: goals[1] || "",
      state: textOf(new RegExp(CL("MT_Stat") + "([\\s\\S]*?)</div>"), part),
      status: /live|started|playing/i.test(cls) && !/not-started|soon/i.test(cls) ? "live" : /finish|ended/i.test(cls) ? "finished" : "upcoming",
      channel: info[0] || "", commentator: info[1] || "", league: info[2] || "", link, slug: slugOf(link)
    });
  }
  return out;
}

export function parsePlayer(html, pageUrl) {
  const m = html.match(/(?:src|href)=["'](https:\/\/[^"']+\/albaplayer\/[^"']+)["']/i);
  let base = m ? m[1] : "";
  if (!base) { // repli : même numéro de serveur, domaine du lecteur
    const slug = slugOf(pageUrl), host = new URL(pageUrl).hostname.replace(/pinkshooters\.com$/, "shootinggames1.com");
    if (slug) base = "https://" + host + "/albaplayer/" + slug + "/";
  }
  const player = safeUrl(base.replace(/\?.*$/, ""));
  if (!player) return null;
  const servers = [...html.matchAll(/albaplayer\/[^"'?]+\/\?serv=(\d+)[^>]*>([^<]*)</g)].map(x => ({ n: +x[1], label: decode(x[2]) }));
  const seen = new Set(), list = [];
  for (const s of servers) if (!seen.has(s.n)) { seen.add(s.n); list.push(s); }
  return { playerUrl: player, servers: list.length ? list : Array.from({ length: 5 }, (_, i) => ({ n: i + 1, label: String(i + 1) })) };
}

async function cached(request, ttl, produce) {
  const cache = caches.default, key = new Request(request.url, { method: "GET" });
  const hit = await cache.match(key); if (hit) return hit;
  const res = await produce();
  if (res.status === 200) { const copy = new Response(res.body, res); copy.headers.set("Cache-Control", "public, max-age=" + ttl); await cache.put(key, copy.clone()); return copy; }
  return res;
}

// Les matchs en direct sont réservés aux abonnés Premium (identifiant + mot de passe).
// Le jeton est vérifié auprès du Worker des licences par liaison de service.
async function premiumOuErreur(request, env) {
  const auth = request.headers.get("Authorization") || "";
  if (!/^Bearer \S{20,}$/.test(auth)) return reply({ error: "Connexion requise : entrez votre identifiant d'abonné.", code: "login" }, 401);
  if (!env.LICENCES) return reply({ error: "Service d'abonnement indisponible.", code: "config" }, 503);
  let r;
  try {
    r = await env.LICENCES.fetch("https://licences/lecteurProGetEntitlement", { method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" }, body: "{}" });
  } catch (e) { return reply({ error: "Vérification de l'abonnement impossible. Réessayez." }, 503); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 || r.status === 403) return reply({ error: j.error || "Session expirée. Reconnectez-vous.", code: "login" }, 401);
  if (!r.ok) return reply({ error: "Vérification de l'abonnement impossible. Réessayez." }, 503);
  if (!j.active) return reply({ error: "Abonnement Premium expiré ou inactif. Contactez l'administrateur pour renouveler.", code: "premium" }, 403);
  return null;
}


let fcmCache={token:"",expires:0};
const b64u=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
const enc=s=>b64u(new TextEncoder().encode(s));
async function fcmAuth(env){
 if(fcmCache.token&&fcmCache.expires>Date.now()+60000)return fcmCache.token;
 if(!env.FIREBASE_SERVICE_ACCOUNT)throw Error("Secret FIREBASE_SERVICE_ACCOUNT absent");
 const a=JSON.parse(env.FIREBASE_SERVICE_ACCOUNT),now=Math.floor(Date.now()/1000);
 const pem=a.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,"");
 const key=await crypto.subtle.importKey("pkcs8",Uint8Array.from(atob(pem),c=>c.charCodeAt(0)),{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
 const unsigned=enc(JSON.stringify({alg:"RS256",typ:"JWT"}))+"."+enc(JSON.stringify({iss:a.client_email,sub:a.client_email,aud:"https://oauth2.googleapis.com/token",iat:now,exp:now+3600,scope:"https://www.googleapis.com/auth/firebase.messaging"}));
 const sig=await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,new TextEncoder().encode(unsigned));
 const r=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:unsigned+"."+b64u(sig)})});
 const j=await r.json();if(!r.ok||!j.access_token)throw Error("OAuth Firebase: "+(j.error_description||j.error||r.status));
 fcmCache={token:j.access_token,expires:Date.now()+(j.expires_in||3600)*1000};return fcmCache.token;
}
async function envoyerBut(env,token,m,side){
 const a=JSON.parse(env.FIREBASE_SERVICE_ACCOUNT),access=await fcmAuth(env),score=(m.homeGoals||"0")+" - "+(m.awayGoals||"0");
 const title="⚽ BUT ! "+(side==="home"?m.home:m.away),body=m.home+" "+score+" "+m.away+(m.league?" · "+m.league:"");
 const r=await fetch("https://fcm.googleapis.com/v1/projects/"+a.project_id+"/messages:send",{method:"POST",headers:{Authorization:"Bearer "+access,"Content-Type":"application/json"},body:JSON.stringify({message:{token,data:{title,body,url:"https://weundeprince6-droid.github.io/MY-WORLD-RS/television.html",tag:"but-"+encodeURIComponent(m.home+"-"+m.away)+"-"+score}}})});
 const j=await r.json().catch(()=>({}));return {ok:r.ok,status:r.status,error:JSON.stringify(j)};
}
async function diffuserBut(env,m,side){
 const list=await env.PUSH_TOKENS.list({prefix:"push:device:",limit:1000});
 for(const item of list.keys){const raw=await env.PUSH_TOKENS.get(item.name);if(!raw)continue;
  let rec;try{rec=JSON.parse(raw)}catch(e){await env.PUSH_TOKENS.delete(item.name);continue}
  const result=await envoyerBut(env,rec.token,m,side);
  if(!result.ok&&(result.status===404||/UNREGISTERED|INVALID_ARGUMENT/.test(result.error)))await env.PUSH_TOKENS.delete(item.name);
 }
}
async function pushRoute(request,env,route){
 if(!env.PUSH_TOKENS)return reply({error:"Stockage push non configuré : ajoutez le binding KV PUSH_TOKENS dans Cloudflare."},503);
 const denied=await premiumOuErreur(request,env);if(denied)return denied;
 const body=await request.json().catch(()=>({})),token=String(body.token||"");
 if(token.length<50||token.length>4096)return reply({error:"Jeton de notification invalide."},400);
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token)),key="push:device:"+b64u(digest);
 if(route==="push/subscribe")await env.PUSH_TOKENS.put(key,JSON.stringify({token,createdAt:new Date().toISOString()}));
 else await env.PUSH_TOKENS.delete(key);
 return reply({ok:true});
}
async function surveillerButs(env){
 if(!env.PUSH_TOKENS||!env.FIREBASE_SERVICE_ACCOUNT)return;
 const r=await fetch(SITE+DAYS.today+"/",{headers:HEADERS});if(!r.ok)throw Error("Source matchs indisponible: "+r.status);
 for(const m of parseMatches(await r.text())){
  if(!m.home||!m.away)continue;
  const key=[m.home,m.away,m.league||""].join("|").toLowerCase(),storage="push:score:"+encodeURIComponent(key);
  const next={h:parseInt(m.homeGoals,10)||0,a:parseInt(m.awayGoals,10)||0,status:m.status};
  const raw=await env.PUSH_TOKENS.get(storage),old=raw?JSON.parse(raw):null;
  await env.PUSH_TOKENS.put(storage,JSON.stringify(next),{expirationTtl:172800});
  if(!old||old.status!=="live"||m.status!=="live")continue;
  if(next.h>old.h)await diffuserBut(env,m,"home");
  if(next.a>old.a)await diffuserBut(env,m,"away");
 }
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization" } });
    if (request.method !== "GET" && request.method !== "POST") return reply({ error: "Méthode non autorisée." }, 405);
    const url = new URL(request.url), route = url.pathname.replace(/^\/+|\/+$/g, "");
    try {
      if (request.method === "POST" && (route === "push/subscribe" || route === "push/unsubscribe")) return await pushRoute(request, env, route);
      if (request.method !== "GET") return reply({ error: "Méthode non autorisée." }, 405);
      if (route === "matches" || route === "player") {
        const refus = await premiumOuErreur(request, env);
        if (refus) return refus;
      }
      if (route === "matches") {
        const day = DAYS[url.searchParams.get("day") || "today"];
        if (!day) return reply({ error: "Jour invalide." }, 400);
        return await cached(request, 15, async () => {
          const r = await fetch(SITE + day + "/", { headers: HEADERS });
          if (!r.ok) return reply({ error: "Kooralive indisponible (" + r.status + ")." }, 502);
          const matches = parseMatches(await r.text());
          return reply({ day: url.searchParams.get("day") || "today", matches, updatedAt: new Date().toISOString() }, 200, 15);
        });
      }
      if (route === "player") {
        const page = safeUrl(url.searchParams.get("u") || "", PAGE_HOSTS);
        if (!page) return reply({ error: "Adresse de match invalide." }, 400);
        return await cached(request, 300, async () => {
          const r = await fetch(page, { headers: HEADERS });
          if (!r.ok) return reply({ error: "Page du match indisponible (" + r.status + ")." }, 502);
          const p = parsePlayer(await r.text(), page);
          return p ? reply({ ...p, page }, 200, 300) : reply({ error: "Lecteur introuvable sur cette page." }, 404);
        });
      }
      return reply({ error: "Route inconnue." }, 404);
    } catch (e) { return reply({ error: "Erreur serveur." }, 500); }
  },
  async scheduled(controller, env, ctx) { ctx.waitUntil(surveillerButs(env).catch(e => console.error("Push goals cron:",e?.message||e))); }
};
