FROM node:20-alpine

WORKDIR /app

# Kutubxonalarni o'rnatish
COPY package*.json ./
RUN npm install --production

# Qolgan barcha kodlarni nusxalash
COPY . .

# Back4App uchun portni ochish (muhim!)
EXPOSE 3000

# Serverni ishga tushirish
CMD ["node", "src/index.js"]