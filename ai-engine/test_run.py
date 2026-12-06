from dotenv import load_dotenv
from langchain_text_splitters import Language
from rag_indexer import build_repo_vector_store
from chains import full_chain

load_dotenv()

mock_repo_files = [
    {
        "path": "src/utils/db.js",
        "lang": Language.JS,
        "content": """
        async function runSafeQuery(queryStr, params = []) {
            return await pool.execute(queryStr, params);
        }
        """,
    }
]

vector_store = build_repo_vector_store(mock_repo_files)
retriever = vector_store.as_retriever(search_kwargs={"k": 1})

sample_diff = """
Line 10: + async function fetchUserOrders(userId, userInputName) {
Line 11: +   const user = await runSafeQuery("SELECT * FROM users WHERE name = '" + userInputName + "'");
Line 12: +   const orders = await runSafeQuery("SELECT * FROM orders");
Line 13: +   const userOrders = [];
Line 14: +   for (let i = 0; i < orders.length; i++) {
Line 15: +     if (orders[i].userId === userId) {
Line 16: +       userOrders.push(orders[i]);
Line 17: +     }
Line 18: +   }
Line 19: +   return userOrders;
Line 20: + }
"""

docs = retriever.invoke(sample_diff)
repo_context = "\n---\n".join(
    [f"// From {d.metadata['file_path']}\n{d.page_content}" for d in docs]
)

result = full_chain.invoke({
    "file_path": "src/controllers/orderController.js",
    "diff_hunk": sample_diff,
    "repo_context": repo_context,
})

print(result.model_dump_json(indent=2))