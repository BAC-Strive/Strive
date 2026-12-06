FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
EXPOSE 8081
# --lan: telefonen forbinder til computerens IP (REACT_NATIVE_PACKAGER_HOSTNAME) via samme wifi
CMD ["npx", "expo", "start", "--lan", "--port", "8081"]
