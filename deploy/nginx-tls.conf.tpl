server {
    listen 127.0.0.1:8443 ssl proxy_protocol;
    server_name __NAMES__;
    ssl_certificate /etc/letsencrypt/live/__HOST__/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/__HOST__/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;

    add_header Strict-Transport-Security "max-age=31536000" always;
    add_header X-Frame-Options "DENY" always;
    client_max_body_size 6m;

    location /.well-known/acme-challenge/ { root /var/www/cadenca-acme; }

    # streaming: live events and the assistant's replies must not be buffered
    location ~ ^/api/v1/(events|assistant/chat)$ {
        proxy_pass http://127.0.0.1:8820;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $proxy_protocol_addr;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 1h;
    }
    location / {
        proxy_pass http://127.0.0.1:8820;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $proxy_protocol_addr;
        proxy_read_timeout 120s;
        gzip on;
        gzip_types application/json text/css application/javascript image/svg+xml;
    }
}
