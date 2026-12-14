"""Isolated Mimo worker with a deterministic echo workflow and in-memory database."""
import sys, json, uuid
from pathlib import Path
sys.path.insert(0, str(Path(sys.argv[1]).resolve()))
from sqlalchemy.orm import Session
from sqlalchemy import create_engine
from app.storage.tables import Base, WorkflowVersion, Project, ProjectPermission
from app.flows import manager
from app.api.routes import flows
from app.runtimes.dispatcher import LocalDispatcher
from app.workers.task_handler import process_run
from app.auth.principals import Principal
from fastapi.encoders import jsonable_encoder
payload=flows.Submit.model_validate_json(sys.stdin.read())
engine=create_engine("sqlite://")
Base.metadata.create_all(engine)
worker=payload.definition['blocks'][1]['config']
actor=Principal('test','project','test')
graph={**worker,"nodes":[{"id":"prompt","type":"input"},{"id":"out","type":"output","config":{"collect":["prompt"]}}],"edges":[{"source":"prompt","target":"out"}],"outputs":{"exports":[{"name":"reply","source":"prompt"}]}}
flows.wake=lambda *args:None
with Session(engine,autoflush=False) as db:
 db.add(Project(id=actor.id,owner_id="owner",name="test",api_key_hash="test"))
 db.add(ProjectPermission(project_id=actor.id,**worker,scope="run_read"))
 db.add(WorkflowVersion(**worker,graph_json=graph))
 db.commit()
 receipt=flows.submit(payload,db,actor,"unique-key")
 jid=uuid.UUID(receipt["job_id"])
 q=LocalDispatcher()
 assert manager.tick(db,jid,q)==1
 rid=q.queued[0]
 assert process_run(db,rid).status=="completed"
 manager.advance_after_run(db,rid,q)
 report=flows.status(jid,db,actor)
 result=flows.output(jid,uuid.UUID(report['exports']['reply']['revision_id']),db,actor)
 print(json.dumps(jsonable_encoder([receipt,report,result])))
