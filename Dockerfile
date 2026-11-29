FROM php:8.3-apache
RUN a2enmod rewrite headers \
 && sed -i 's/AllowOverride None/AllowOverride All/g' /etc/apache2/apache2.conf \
 && echo 'ServerTokens Prod\nServerSignature Off' >> /etc/apache2/apache2.conf
COPY public/ /var/www/html/
RUN sed -i "s/__VER__/$(date +%Y%m%d%H%M)/" /var/www/html/index.html && chown -R www-data:www-data /var/www/html
ENV O2_DATA=/data
CMD ["sh","-c","mkdir -p /data && chown -R www-data:www-data /data && sed -i \"s/Listen 80/Listen ${PORT:-80}/\" /etc/apache2/ports.conf && sed -i \"s/:80>/:${PORT:-80}>/\" /etc/apache2/sites-enabled/000-default.conf && exec apache2-foreground"]
