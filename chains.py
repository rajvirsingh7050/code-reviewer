from dotenv import load_dotenv
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_groq import ChatGroq
from langchain_core.output_parsers import StrOutputParser
from langchain_core.runnables import RunnableParallel

from schemas import ReviewOutput
from prompts import security_prompt, performance_prompt, logic_prompt, synthesizer_prompt

load_dotenv()

model_groq = ChatGroq(model="llama-3.3-70b-versatile")
model_gemini = ChatGoogleGenerativeAI(model="gemini-2.5-flash")

parser = StrOutputParser()
review_parser = model_gemini.with_structured_output(ReviewOutput)

parallel_chain = RunnableParallel({
    'first_chain' : security_prompt | model_groq | parser,
    'second_chain' : performance_prompt | model_groq | parser,
    'third_chain' : logic_prompt | model_gemini | parser,
})

full_chain = parallel_chain | synthesizer_prompt | review_parser