# Construit depuis la racine du dépôt (voir compose.yaml) : trame, dépendance locale
# (file:../trame), est copié à côté de l'application
FROM node:24-alpine

WORKDIR /app

COPY trame /trame
COPY apicroche/package*.json ./
RUN npm install

COPY apicroche .

EXPOSE 5030

CMD ["npm", "start"]
