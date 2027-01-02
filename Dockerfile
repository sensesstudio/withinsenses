FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js api.js db.js stripe.js mail.js staff.js mindbody.js ./
COPY sql ./sql
COPY public ./public
COPY admin ./admin
EXPOSE 3000
CMD ["node", "server.js"]
