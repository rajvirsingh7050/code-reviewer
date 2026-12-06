from dotenv import load_dotenv
load_dotenv()

from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_groq import ChatGroq
from langchain_core.output_parsers import StrOutputParser
from langchain_core.runnables import RunnableParallel
from operator import itemgetter
from langchain_huggingface import HuggingFaceEmbeddings


from schemas import ReviewOutput
from prompts import security_prompt, performance_prompt, logic_prompt, synthesizer_prompt

model_groq = ChatGroq(model="openai/gpt-oss-120b")
model_gemini = ChatGoogleGenerativeAI(model="gemini-3.8-flash")

parser = StrOutputParser()
review_parser = model_groq.with_structured_output(ReviewOutput)

parallel_chain = RunnableParallel({
    'security_report' : security_prompt | model_groq | parser,
    'performance_report' : performance_prompt | model_groq | parser,
    'logic_report' : logic_prompt | model_groq | parser,
    'file_path': itemgetter('file_path'),
    'diff_hunk': itemgetter('diff_hunk'),
})

full_chain = parallel_chain | synthesizer_prompt | review_parser