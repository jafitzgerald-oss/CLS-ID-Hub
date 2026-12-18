FROM python:3.13-slim

WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir pyyaml

COPY . /app
ENV CLS_STUDIO_HOST=0.0.0.0
ENV CLS_STUDIO_PORT=8790
EXPOSE 8790

CMD ["python3", "/app/server.py"]
