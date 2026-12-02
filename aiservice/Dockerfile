FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 AI_MODEL_DIR=/models PYTHONPATH=/app/src
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY src/ ./src/
EXPOSE 8001
CMD ["uvicorn", "partsarc_ai.api:app", "--host", "0.0.0.0", "--port", "8001"]
