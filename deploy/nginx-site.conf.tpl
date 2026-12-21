# __HOST__: Cadenca (site + console + MCP + assistant), engine on 127.0.0.1:8820 (cadenca.service).
# TLS behind the SNI router on :443 like the other sites. Undo: rm this file && nginx -t && systemctl reload nginx
server {
    listen 80;
    listen [::]:80;
    server_name __NAMES__;
    location /.well-known/acme-challenge/ { root /var/www/cadenca-acme; }
    location / { return 301 https://__HOST__$request_uri; }
}
__TLS__
