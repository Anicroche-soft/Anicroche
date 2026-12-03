# Construit depuis la racine du dépôt (voir compose.yaml) : trame, dépendance locale
# (file:../trame) servie au navigateur, est copié à côté de l'application
FROM node:24-alpine

WORKDIR /app

COPY trame /trame
COPY anicroche/package*.json ./
RUN npm install

COPY anicroche .

EXPOSE 4030

CMD ["npm", "start"]
