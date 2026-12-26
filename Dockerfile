FROM python:3.12-alpine
WORKDIR /app
RUN apk add --no-cache tzdata && addgroup -S dropcode && adduser -S -G dropcode dropcode && mkdir /data && chown dropcode:dropcode /data
COPY index.html guide.html 404.html robots.txt sitemap.xml site.webmanifest ./
COPY css ./css
COPY js ./js
COPY assets ./assets
COPY admin ./admin
COPY server.py site_editor.py ./
ENV PORT=80 DATA_DIR=/data PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
VOLUME ["/data"]
USER dropcode
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:80/health',timeout=3)"
CMD ["python", "server.py"]
