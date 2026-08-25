FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY . .

ENV NODE_ENV=development
ENV PORT=8000
ENV REQUIRE_KEY_VAULT_SECRETS=false
ENV LOCAL_DEV_AUTH_ENABLED=true
ENV LOCAL_DEV_DATA_FALLBACK_ENABLED=true
ENV LOCAL_DEV_LOGIN_EMAIL=nia.moyo@foodiebar.example
ENV LOCAL_DEV_LOGIN_PASSWORD=FoodieBar@123

EXPOSE 8000

CMD ["node", "server.js"]
