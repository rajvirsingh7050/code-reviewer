from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from typing import List
from dotenv import load_dotenv
from langchain_text_splitters import Language

from chains import full_chain
from schemas import ReviewOutput
from rag_indexer import build_repo_vector_store
from chains import full_chain

load_dotenv()

app = FastAPI()

REPO_INDEXES = {} # to be upgrated later

class RepoFileInput(BaseModel):
    path: str
    language: Language = Language.PYTHON
    content: str

class IndexRepoRequest(BaseModel):
    repo_id: str
    files: List[RepoFileInput]

class ReviewHunkRequest(BaseModel):
    repo_id: str
    file_path: str
    diff_hunk: str
    k: int = 3

@app.post("/index-repo")
def index_repository(req: IndexRepoRequest):
    repo_files = [
        {"path": f.path, "lang": f.language, "content": f.content}
        for f in req.files
    ]
    vector_store = build_repo_vector_store(repo_files)
    REPO_INDEXES[req.repo_id] = vector_store
    return {"status": "indexed", "repo_id": req.repo_id, "files_count": len(repo_files)}


@app.post("/review", response_model=ReviewOutput)
def review_diff_hunk(req: ReviewHunkRequest):
    vector_store = REPO_INDEXES.get(req.repo_id)
    if not vector_store:
        raise HTTPException(status_code=404, detail="Repository not indexed yet. Call /index-repo first.")

    docs = vector_store.as_retriever(search_kwargs={"k": req.k}).invoke(req.diff_hunk)
    repo_context = "\n---\n".join(
        [f"// From {d.metadata['file_path']}\n{d.page_content}" for d in docs]
    )

    return full_chain.invoke({
        "file_path": req.file_path,
        "diff_hunk": req.diff_hunk,
        "repo_context": repo_context,
    })