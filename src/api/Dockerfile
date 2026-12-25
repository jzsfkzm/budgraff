FROM php:8.3-cli
RUN docker-php-ext-install pdo_mysql
WORKDIR /app
COPY . .
CMD ["sh", "-c", "php migrate.php && php -S 0.0.0.0:8000 -t public public/index.php"]
