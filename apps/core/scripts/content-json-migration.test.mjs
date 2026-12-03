import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const migration = name => readFileSync(new URL("../migrations/" + name, import.meta.url), "utf8");
const id = n => "cnt_" + String(n).padStart(32,"0");
const file = "fil_" + "a".repeat(32);
const change = "cchg_" + "b".repeat(32);
const text = '保养说明\n"quoted" 😀';

function insert(db,table,row){
  const fields=Object.keys(row);
  db.prepare("INSERT INTO "+table+"("+fields.join(",")+") VALUES("+fields.map(()=>"?").join(",")+")").run(...Object.values(row));
}
function entry(n,kind,extra={}){
  return {id:id(n),space_id:"space",parent_model_key:"task",parent_record_id:"parent",
    kind,title:null,text_value:null,file_id:null,link_url:null,sort_order:n,version:1,
    created_at:"created",updated_at:"updated",deleted_at:null,
    created_by_principal_type:"user",created_by_principal_id:"user",created_by_principal_name_snapshot:"User",
    created_by_actor_type:"agent",created_by_actor_id:"agent",updated_by_principal_type:"user",
    updated_by_principal_id:"user",updated_by_principal_name_snapshot:"User",
    updated_by_actor_type:"agent",updated_by_actor_id:"agent",mutation_token:null,...extra};
}
function fixture(){
  const db=new DatabaseSync(":memory:");
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE schema_metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL);
    INSERT INTO schema_metadata VALUES('schema_version','86');
    CREATE TABLE spaces(id TEXT PRIMARY KEY);
    INSERT INTO spaces VALUES('space');
    CREATE TABLE resource_records(id TEXT PRIMARY KEY,space_id TEXT,model_key TEXT,deleted_at TEXT);
    INSERT INTO resource_records VALUES('parent','space','task',NULL),('other','space','task',NULL);
    CREATE TABLE files(id TEXT PRIMARY KEY,space_id TEXT,status TEXT,encryption_key_version INTEGER);
    CREATE TABLE file_upload_sessions(file_id TEXT,space_id TEXT,model_key TEXT,record_id TEXT,field_key TEXT,destination TEXT,status TEXT,encryption_key_version INTEGER);
    CREATE TABLE resource_file_links(file_id TEXT);
    CREATE TABLE delegations(id TEXT PRIMARY KEY,max_uses INTEGER,consumed_at TEXT,consumed_by_change_id TEXT,revoked_at TEXT,expires_at TEXT);
    INSERT INTO delegations VALUES('delegation',1,NULL,NULL,NULL,NULL);
  `);
  db.exec(migration("0087_content_capability.sql"));
  db.exec(migration("0088_content_file_isolation.sql"));
  db.exec("UPDATE schema_metadata SET value='89' WHERE key='schema_version'");
  insert(db,"files",{id:file,space_id:"space",status:"ready",encryption_key_version:null});
  insert(db,"file_upload_sessions",{file_id:file,space_id:"space",model_key:"task",record_id:"parent",field_key:"__content",destination:"native",status:"completed",encryption_key_version:null});
  insert(db,"content_entries",entry(1,"text",{text_value:text}));
  insert(db,"content_entries",entry(2,"link",{link_url:"https://example.com/?a=b"}));
  insert(db,"content_entries",entry(3,"file",{file_id:file}));
  insert(db,"content_entries",entry(4,"text",{text_value:"deleted",deleted_at:"deleted",version:2}));
  insert(db,"content_entry_changes",{id:change,content_entry_id:id(1),space_id:"space",parent_model_key:"task",parent_record_id:"parent",operation:"create",version_before:null,version_after:1,principal_type:"user",principal_id:"user",actor_type:"agent",actor_id:"agent",application_id:"app",delegation_id:"delegation",changed_fields_json:'["value"]',occurred_at:"occurred"});
  insert(db,"content_entry_change_delegations",{change_id:change,delegation_id:"delegation",chain_position:0});
  db.exec("UPDATE resource_records SET deleted_at='parent-deleted' WHERE id='parent'");
  return db;
}
test("schema 90 preserves populated Content, deleted entries, audit and already-consumed delegations",()=>{
  const db=fixture();
  try {
    const rows=db.prepare("SELECT * FROM content_entries ORDER BY id").all();
    const audit=db.prepare("SELECT * FROM content_entry_changes").all();
    const chains=db.prepare("SELECT * FROM content_entry_change_delegations").all();
    const grants=db.prepare("SELECT * FROM delegations").all();
    db.exec(migration("0090_content_json_storage.sql"));
    const after=db.prepare("SELECT * FROM content_entries ORDER BY id").all();
    assert.deepEqual(after.map(row=>JSON.parse(row.value_json)),[text,{url:"https://example.com/?a=b"},{fileId:file},"deleted"]);
    assert.deepEqual(after.map(({value_json,...row})=>({...row})),rows.map(row=>({...row})));
    assert.deepEqual(db.prepare("SELECT * FROM content_entry_changes").all(),audit);
    assert.deepEqual(db.prepare("SELECT * FROM content_entry_change_delegations").all(),chains);
    assert.deepEqual(db.prepare("SELECT * FROM delegations").all(),grants);
    assert.equal(grants[0].consumed_by_change_id,change);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
    assert.throws(()=>db.prepare("UPDATE files SET status='deleting' WHERE id=?").run(file),/CONTENT_FILE_IN_USE/);
    assert.throws(()=>db.prepare("UPDATE content_entries SET value_json=? WHERE id=?").run('"hidden"',id(1)),/CONTENT_PARENT_UNAVAILABLE/);
    assert.equal(db.prepare("SELECT value FROM schema_metadata WHERE key='schema_version'").get().value,"90");

    db.exec("UPDATE resource_records SET deleted_at=NULL WHERE id='parent'");
    // Old Worker still writes the old fields during a rolling deployment.
    insert(db,"content_entries",entry(5,"text",{text_value:"old worker"}));
    assert.equal(JSON.parse(db.prepare("SELECT value_json FROM content_entries WHERE id=?").get(id(5)).value_json),"old worker");
    db.prepare("UPDATE content_entries SET text_value=?,version=2 WHERE id=?").run("legacy update",id(5));
    assert.equal(JSON.parse(db.prepare("SELECT value_json FROM content_entries WHERE id=?").get(id(5)).value_json),"legacy update");
    // Storage has no per-kind DDL for ordinary future JSON shapes.
    insert(db,"content_entries",entry(6,"table",{value_json:'{"columns":["x"],"rows":[[1]]}'}));
    assert.deepEqual(JSON.parse(db.prepare("SELECT value_json FROM content_entries WHERE id=?").get(id(6)).value_json),{columns:["x"],rows:[[1]]});
    assert.throws(()=>insert(db,"content_entries",entry(7,"table",{value_json:"invalid"})),/CHECK constraint failed/);
    assert.throws(()=>insert(db,"content_entries",entry(8,"file",{file_id:file,parent_record_id:"other"})),/CONTENT_FILE_UNAVAILABLE/);
    assert.throws(()=>insert(db,"resource_file_links",{file_id:file}),/CONTENT_FILE_RESERVED/);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
  } finally { db.close(); }
});

test("schema 90 rejects an unexpected schema before changing Content tables",()=>{
  const db=fixture();
  try{
    db.exec("UPDATE schema_metadata SET value='88'");
    assert.throws(()=>db.exec(migration("0090_content_json_storage.sql")),/CHECK constraint failed/);
    assert.ok(!db.prepare("PRAGMA table_info(content_entries)").all().some(c=>c.name==="value_json"));
  }finally{db.close();}
});

test("schema 91 bridges old writers and JSON-only writers; references remain protected",()=>{
  const db=fixture();
  try{
    db.exec(migration("0090_content_json_storage.sql"));
    const before=db.prepare("SELECT * FROM content_entry_changes").all();
    const chains=db.prepare("SELECT * FROM content_entry_change_delegations").all();
    db.exec(migration("0091_content_json_reference_bridge.sql"));
    const links=()=>db.prepare("SELECT * FROM content_file_links ORDER BY content_entry_id").all();
    assert.deepEqual(links().map(r=>({...r})),[{content_entry_id:id(3),reference_path:"/fileId",file_id:file}]);
    assert.deepEqual(db.prepare("SELECT * FROM content_entry_changes").all(),before);
    assert.deepEqual(db.prepare("SELECT * FROM content_entry_change_delegations").all(),chains);
    assert.throws(()=>db.prepare("UPDATE files SET status='deleting' WHERE id=?").run(file),/CONTENT_FILE_IN_USE/);
    db.exec("UPDATE resource_records SET deleted_at=NULL WHERE id='parent'");
    const {text_value,file_id,link_url,...base}=entry(5,"text");
    insert(db,"content_json_entries",{...base,value_json:'"new writer"'});
    assert.equal(db.prepare("SELECT text_value FROM content_entries WHERE id=?").get(id(5)).text_value,"new writer");
    db.prepare("UPDATE content_json_entries SET value_json=?,version=2 WHERE id=? AND version=1").run('"changed"',id(5));
    assert.equal(db.prepare("SELECT value_json FROM content_entries WHERE id=?").get(id(5)).value_json,'"changed"');
    db.prepare("UPDATE content_entries SET text_value=?,version=3 WHERE id=?").run("legacy again",id(5));
    assert.equal(db.prepare("SELECT value_json FROM content_entries WHERE id=?").get(id(5)).value_json,'"legacy again"');
    insert(db,"content_entries",entry(6,"file",{file_id:file}));
    assert.equal(links().length,2);
    const {text_value:_t,file_id:_f,link_url:_l,...fileBase}=entry(7,"file");
    insert(db,"content_json_entries",{...fileBase,value_json:JSON.stringify({fileId:file})});
    assert.equal(links().length,3);
    assert.throws(()=>insert(db,"content_json_entries",{...fileBase,id:id(8),parent_record_id:"other",value_json:JSON.stringify({fileId:file})}),/CONTENT_FILE_UNAVAILABLE/);
    db.prepare("UPDATE content_json_entries SET deleted_at='deleted',version=2 WHERE id=?").run(id(3));
    db.prepare("UPDATE content_entries SET deleted_at='deleted',version=2 WHERE id=?").run(id(6));
    assert.equal(links().length,1);
    assert.throws(()=>db.prepare("UPDATE files SET status='deleting' WHERE id=?").run(file),/CONTENT_FILE_IN_USE/);
    db.prepare("UPDATE content_json_entries SET deleted_at='deleted',version=2 WHERE id=?").run(id(7));
    assert.equal(links().length,0);
    db.prepare("UPDATE files SET status='deleting' WHERE id=?").run(file);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
    assert.equal(db.prepare("SELECT value FROM schema_metadata WHERE key='schema_version'").get().value,"91");
  }finally{db.close();}
});

test("schema 92 removes legacy columns, preserves all canonical data and supports the schema-91 Worker",()=>{
  const db=fixture();
  try{
    db.exec(migration("0090_content_json_storage.sql"));
    db.exec(migration("0091_content_json_reference_bridge.sql"));
    const snapshots=()=>["content_json_entries","content_entry_changes","content_entry_change_delegations","content_file_links","delegations"].map(t=>db.prepare("SELECT * FROM "+t+" ORDER BY 1").all());
    const before=snapshots();
    db.exec(migration("0092_content_json_final_storage.sql"));
    assert.deepEqual(snapshots(),before);
    const columns=db.prepare("PRAGMA table_info(content_entries)").all();
    assert.ok(columns.every(c=>!["text_value","link_url","file_id"].includes(c.name)));
    assert.equal(columns.find(c=>c.name==="value_json").notnull,1);
    assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE name LIKE 'trg_content_json_legacy_%'").get().n,0);
    assert.throws(()=>db.prepare("UPDATE files SET status='deleting' WHERE id=?").run(file),/CONTENT_FILE_IN_USE/);
    assert.throws(()=>db.prepare("UPDATE content_json_entries SET title='hidden' WHERE id=?").run(id(1)),/CONTENT_PARENT_UNAVAILABLE/);
    db.exec("UPDATE resource_records SET deleted_at=NULL WHERE id='parent'");
    const {text_value,file_id,link_url,...base}=entry(5,"text");
    insert(db,"content_json_entries",{...base,value_json:'"new writer"'});
    db.prepare("UPDATE content_json_entries SET value_json=?,version=2 WHERE id=? AND version=1").run('"changed"',id(5));
    assert.equal(db.prepare("SELECT value_json FROM content_entries WHERE id=?").get(id(5)).value_json,'"changed"');
    assert.throws(()=>db.prepare("UPDATE content_entries SET value_json=NULL WHERE id=?").run(id(5)),/NOT NULL/);
    assert.throws(()=>db.prepare("UPDATE content_json_entries SET value_json='invalid' WHERE id=?").run(id(5)),/CONTENT_VALUE_INVALID/);
    const {text_value:_t,file_id:_f,link_url:_l,...fileBase}=entry(6,"file");
    insert(db,"content_json_entries",{...fileBase,value_json:JSON.stringify({fileId:file})});
    assert.equal(db.prepare("SELECT count(*) n FROM content_file_links").get().n,2);
    assert.throws(()=>insert(db,"content_json_entries",{...fileBase,id:id(7),parent_record_id:"other",value_json:JSON.stringify({fileId:file})}),/CONTENT_FILE_UNAVAILABLE/);
    assert.throws(()=>db.prepare("UPDATE content_json_entries SET value_json=? WHERE id=?").run(JSON.stringify({fileId:"fil_"+"b".repeat(32)}),id(6)),/CONTENT_FILE_UNAVAILABLE/);
    db.prepare("UPDATE content_json_entries SET deleted_at='deleted',version=2 WHERE id=?").run(id(3));
    assert.throws(()=>db.prepare("UPDATE files SET status='deleting' WHERE id=?").run(file),/CONTENT_FILE_IN_USE/);
    db.prepare("UPDATE content_json_entries SET deleted_at='deleted',version=2 WHERE id=?").run(id(6));
    assert.equal(db.prepare("SELECT count(*) n FROM content_file_links").get().n,0);
    db.prepare("UPDATE files SET status='deleting' WHERE id=?").run(file);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
    assert.equal(db.prepare("SELECT value FROM schema_metadata WHERE key='schema_version'").get().value,"92");
  }finally{db.close();}
});

test("schema 92 fails closed before DDL on missing active file projection",()=>{
  const db=fixture();
  try{
    db.exec(migration("0090_content_json_storage.sql"));
    db.exec(migration("0091_content_json_reference_bridge.sql"));
    db.exec("DELETE FROM content_file_links");
    assert.throws(()=>db.exec(migration("0092_content_json_final_storage.sql")),/CHECK constraint failed/);
    assert.ok(db.prepare("PRAGMA table_info(content_entries)").all().some(c=>c.name==="file_id"));
    assert.equal(db.prepare("SELECT value FROM schema_metadata WHERE key='schema_version'").get().value,"91");
  }finally{db.close();}
});
