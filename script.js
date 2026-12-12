// SUCCESS OFFICAL admin panel. Supabase Auth + RLS; never expose service-role keys.
const SUPABASE_URL = "https://zsrybfrnvxzdszxcovxi.supabase.co";
const SUPABASE_KEY = "sb_publishable_zs76rYXV78qbCFy4E81JXA_bOMJkQEz";
const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const ADMIN_UID = "78fc3f2f-b7d0-44a6-86a9-ded4b902f035";
const PDF_BUCKET = "study-pdfs";
const $ = id => document.getElementById(id);
let activeTab = "subjects", records = [], lookups = {subjects:[],batches:[],chapters:[]}, editId = null;
let existingMaterialUrl = null;
const config = {
 subjects:{title:"Subjects",table:"subjects",fields:[["name","Subject name","text",true],["slug","Slug (e.g. english)","text",true],["sort_order","Display order","number",false],["is_active","Active","checkbox",false]]},
 batches:{title:"Batches",table:"batches",fields:[["subject_id","Subject","select:subjects",true],["name","Batch name","text",true],["description","Description","textarea",false],["thumbnail_url","Thumbnail URL (optional)","url",false],["is_active","Active","checkbox",false]]},
 chapters:{title:"Chapters",table:"chapters",fields:[["batch_id","Batch","select:batches",true],["name","Chapter name","text",true],["sort_order","Display order","number",false]]},
 materials:{title:"Videos & PDFs",table:"materials",fields:[["chapter_id","Chapter","select:chapters",true],["title","Title","text",true],["material_type","Type","select:types",true],["media_url","Media URL (for videos or existing links)","url",false],["duration_seconds","Duration in seconds (video)","number",false],["sort_order","Display order","number",false]]}
};
function notify(msg,bad=false){$("notice").textContent=msg;$("notice").classList.toggle("error",bad)}
function escapeHtml(v=""){return String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
async function checkAdmin(session){
 if(!session){$("loginPanel").hidden=false;$("dashboard").hidden=true;return}
 const {data,error}=await db.from("admin_users").select("user_id").eq("user_id",session.user.id).maybeSingle();
 if(error||!data||session.user.id!==ADMIN_UID){await db.auth.signOut();$("loginPanel").hidden=false;$("dashboard").hidden=true;$("loginMessage").textContent="This account is not registered as an administrator.";return}
 $("loginPanel").hidden=true;$("dashboard").hidden=false;await loadLookups();await loadRows();
}
$("loginForm").addEventListener("submit",async e=>{e.preventDefault();$("loginMessage").textContent="Signing in…";$("loginMessage").className="message";const {data,error}=await db.auth.signInWithPassword({email:$("email").value.trim(),password:$("password").value});if(error){$("loginMessage").textContent=error.message;$("loginMessage").className="message error";return}await checkAdmin(data.session)});
$("logout").addEventListener("click",async()=>{await db.auth.signOut();location.reload()});
db.auth.onAuthStateChange((_event,session)=>{if(session)checkAdmin(session);else{$("loginPanel").hidden=false;$("dashboard").hidden=true}});
document.querySelectorAll(".tab").forEach(b=>b.addEventListener("click",()=>{activeTab=b.dataset.tab;document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x===b));$("sectionTitle").textContent=config[activeTab].title;editId=null;$("editor").hidden=true;loadLookups().then(loadRows)}));
async function loadLookups(){
 const [s,b,c]=await Promise.all([db.from("subjects").select("id,name").order("sort_order"),db.from("batches").select("id,name,subject_id").order("created_at"),db.from("chapters").select("id,name,batch_id").order("sort_order")]);
 if(!s.error)lookups.subjects=s.data||[];if(!b.error)lookups.batches=b.data||[];if(!c.error)lookups.chapters=c.data||[];
}
async function loadRows(){
 notify("Loading…");const cfg=config[activeTab];let query=db.from(cfg.table).select("*");
 if(activeTab==="batches")query=query.order("created_at",{ascending:false});else query=query.order("sort_order");
 const {data,error}=await query;if(error){notify(error.message,true);$("rows").innerHTML="";return}
 records=data||[];notify(`${records.length} ${cfg.title.toLowerCase()} found.`);renderRows();
}
function relationName(row){
 if(activeTab==="batches")return lookups.subjects.find(x=>x.id===row.subject_id)?.name||"Subject";
 if(activeTab==="chapters")return lookups.batches.find(x=>x.id===row.batch_id)?.name||"Batch";
 if(activeTab==="materials")return lookups.chapters.find(x=>x.id===row.chapter_id)?.name||"Chapter";
 return row.is_active===false?"Inactive":"Active";
}
function renderRows(){
 $("rows").innerHTML=records.length?records.map(r=>`<div class="row"><div><div class="row-title">${escapeHtml(r.name||r.title||"Untitled")}</div><div class="row-sub">${escapeHtml(relationName(r))}${r.material_type?` · ${escapeHtml(r.material_type.toUpperCase())}`:""}${r.is_active===false?" · Inactive":""}</div></div><div class="row-actions"><button data-edit="${r.id}">Edit</button><button class="delete" data-delete="${r.id}">Delete</button></div></div>`).join(""):`<div class="empty">Nothing here yet. Use “Add new” to create your first item.</div>`;
 $("rows").querySelectorAll("[data-edit]").forEach(b=>b.addEventListener("click",()=>openEditor(b.dataset.edit)));
 $("rows").querySelectorAll("[data-delete]").forEach(b=>b.addEventListener("click",()=>deleteRow(b.dataset.delete)));
}
function selectOptions(key){if(key==="types")return [["video","Video"],["pdf","PDF"]];return (lookups[key]||[]).map(r=>[r.id,r.name])}
function fieldMarkup(field,value){
 const [key,label,type,required]=field;const req=required?"required":"";
 if(type==="checkbox")return `<label>${escapeHtml(label)}<input name="${key}" type="checkbox" ${value===false?"":"checked"}></label>`;
 if(type.startsWith("select:")){const opts=selectOptions(type.split(":")[1]);return `<label>${escapeHtml(label)}<select name="${key}" ${req}><option value="">Choose…</option>${opts.map(([v,t])=>`<option value="${escapeHtml(v)}" ${value===v?"selected":""}>${escapeHtml(t)}</option>`).join("")}</select></label>`}
 if(type==="textarea")return `<label class="wide">${escapeHtml(label)}<textarea name="${key}" ${req}>${escapeHtml(value||"")}</textarea></label>`;
 return `<label>${escapeHtml(label)}<input name="${key}" type="${type}" value="${escapeHtml(value??"")}" ${req} ${type==="number"?'min="0"':""}></label>`;
}
function updatePdfField(){
 const type=$('#editor [name="material_type"]')?.value;
 const old=$("pdfUploadArea");if(old)old.hidden=type!=="pdf";
 const urlLabel=$('#editor [name="media_url"]')?.closest("label");
 if(urlLabel)urlLabel.querySelector("span")?.remove();
}
function openEditor(id=null){
 editId=id;const row=id?records.find(x=>x.id===id):{};existingMaterialUrl=row?.media_url||null;
 const fields=config[activeTab].fields;
 $("editor").innerHTML=`<div class="editor-grid">${fields.map(f=>fieldMarkup(f,row?.[f[0]])).join("")}
 ${activeTab==="materials"?`<label class="wide" id="pdfUploadArea" hidden>Upload PDF file<input id="pdfFile" type="file" accept="application/pdf,.pdf"><small style="color:#92a4ba;font-weight:400">PDF will be uploaded to secure project storage. Max 50 MB.</small></label>`:""}
 </div><div class="editor-actions"><button id="saveRecord" class="primary">Save</button><button id="cancelEdit" class="ghost">Cancel</button></div>`;
 $("editor").hidden=false;$("cancelEdit").onclick=()=>{$("editor").hidden=true;editId=null};
 if(activeTab==="materials"){$('#editor [name="material_type"]').addEventListener("change",updatePdfField);updatePdfField()}
 $("saveRecord").onclick=saveRecord;
}
$("addNew").addEventListener("click",()=>openEditor());
async function saveRecord(){
 const cfg=config[activeTab],payload={};
 for(const [key,label,type] of cfg.fields){
  const el=$(`#editor [name="${key}"]`);
  if(type==="checkbox")payload[key]=el.checked;
  else if(type==="number")payload[key]=el.value===""?null:Number(el.value);
  else payload[key]=el.value.trim()||null;
 }
 if(activeTab==="subjects"&&!editId)payload.is_active=true;
 if(activeTab==="materials"){
  const kind=payload.material_type, file=$("pdfFile")?.files?.[0];
  if(kind==="pdf"&&file){
   if(file.type!=="application/pdf"&&!file.name.toLowerCase().endsWith(".pdf")){notify("Please select a PDF file.",true);return}
   if(file.size>50*1024*1024){notify("PDF must be 50 MB or smaller.",true);return}
   const safeName=file.name.replace(/[^a-zA-Z0-9._-]/g,"_");
   const path=`${crypto.randomUUID()}-${safeName}`;
   notify("Uploading PDF…");$("saveRecord").disabled=true;
   const {error:uploadError}=await db.storage.from(PDF_BUCKET).upload(path,file,{contentType:"application/pdf",upsert:false});
   if(uploadError){$("saveRecord").disabled=false;notify("PDF upload failed: "+uploadError.message,true);return}
   payload.media_url=db.storage.from(PDF_BUCKET).getPublicUrl(path).data.publicUrl;
  } else if(kind==="pdf"&&!payload.media_url&&!existingMaterialUrl){
   notify("Select a PDF file or enter an existing PDF URL.",true);return;
  }
  if(kind==="video"&&!payload.media_url){notify("Enter a video URL.",true);return}
 }
 notify("Saving…");$("saveRecord").disabled=true;
 const result=editId?await db.from(cfg.table).update(payload).eq("id",editId):await db.from(cfg.table).insert(payload);
 $("saveRecord").disabled=false;
 if(result.error){notify(result.error.message,true);return}
 $("editor").hidden=true;editId=null;notify("Saved successfully.");await loadLookups();await loadRows();
}
async function deleteRow(id){
 const label=records.find(x=>x.id===id)?.name||records.find(x=>x.id===id)?.title||"this item";
 if(!confirm(`Delete "${label}"? This may be blocked if it still has linked content.`))return;
 const {error}=await db.from(config[activeTab].table).delete().eq("id",id);
 if(error){notify(error.message,true);return}notify("Deleted.");await loadLookups();await loadRows();
}
(async()=>{const {data:{session}}=await db.auth.getSession();await checkAdmin(session)})();
