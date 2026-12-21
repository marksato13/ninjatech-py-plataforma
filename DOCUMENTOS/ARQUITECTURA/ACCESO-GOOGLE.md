# 01-P-06 · Activación del acceso con Google

El proveedor identifica a la persona. Los permisos, el rol y la organización se resuelven en Ninja Tech. El botón se ofrece en `/login` cuando la API del mismo entorno anuncia un cliente configurado. El flujo existente de Brevo y los códigos de respaldo siguen siendo métodos de recuperación de contraseña local.

## Requisitos por entorno

1. El responsable de la aplicación abre [Clientes de Google Auth Platform](https://console.cloud.google.com/auth/clients) en el proyecto correcto. Define marca, soporte y audiencia. Para un piloto externo en pruebas limita el acceso a la identidad de QA que controla el responsable.
2. Registra un cliente de tipo **Aplicación web** para pruebas. En orígenes JavaScript agrega `http://localhost` y `http://localhost:3018`. Para un entorno compartido usa su propio cliente y origen HTTPS exacto. Para producción el origen es `https://ninjasec-pe.duckdns.org`. Excluye rutas, fragmentos y comodines. Confirma en consola que Google acepta el dominio. [Configuración del cliente web](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).
3. Configura solo el identificador público en `GOOGLE_CLIENT_ID` del backend correspondiente. El navegador devuelve una credencial por callback y el servidor verifica su firma. No se requiere secreto OAuth, claves SMTP ni acceso a Gmail. En las dos recetas de staging la opción queda apagada de forma intencional.
4. Para una versión con la nueva columna, prueba la migración en PostgreSQL descartable antes del despliegue. Aplica el proceso habitual de publicación, comprueba la disponibilidad del endpoint `GET /api/v1/auth/google/config` y abre `/login` en una sesión limpia. El ID publicado debe coincidir con el de ese ambiente.
5. Para apagar Google, vacía el identificador del entorno, recrea solo el backend con el procedimiento de ese entorno y comprueba `enabled=false` e ingreso por contraseña. Conserva los vínculos previos al desactivar el proveedor.

## Prueba de aceptación con identidad temporal

- Usar una cuenta de Google de QA y una cuenta local **Cliente** del mismo correo, sin datos de negocio. Confirmar antes que el correo está libre. Completar el alta local por el enlace de primera contraseña. No usar personas del equipo para esta prueba.
- En incógnito, elegir Google y completar el consentimiento de QA. Comprobar destino `/portal`, identidad, organización y ausencia de menús internos. Repetir el ingreso. La misma identidad debe funcionar en ambas ocasiones.
- Revisar dos eventos `user.google_login` para esa cuenta. Nunca adjuntar la credencial de Google ni la sesión del portal a la evidencia. Verificar que la contraseña local original sigue funcionando.
- Desactivar la cuenta de prueba, comprobar rechazo, retirarla desde Usuarios y verificar que el correo queda libre. Retirar también el acceso de prueba en Google si se concedió exclusivamente para este ensayo.
- Registrar por separado la simulación automatizada y la validación de Google real. La primera comprueba la lógica local. La segunda valida origen, consentimiento y firma con el proveedor real.

## Secuencia de la rama

```mermaid
sequenceDiagram
    participant P as Persona
    participant W as Web
    participant G as Google
    participant A as API
    participant D as PostgreSQL
    W->>A: GET /auth/google/config
    alt Opción habilitada
        W->>G: Cargar botón oficial
        P->>G: Elegir cuenta y consentir
        G-->>W: Credencial de identidad
        W->>A: POST /auth/google
        A->>A: Verificar firma, emisor, audiencia y vigencia
        A->>D: Buscar cuenta habilitada, correo y vínculo
        alt Cuenta e identidad válidas
            A->>D: Guardar vínculo único y evento de acceso
            A-->>W: Sesión y destino por rol
            W->>A: Confirmar sesión y alcance con /auth/me
        else Rechazo
            A-->>W: Motivo y alternativa de acceso
        end
    else Desactivada
        W-->>P: Formulario de contraseña y recuperación
    end
```

Para la primera vinculación se exige correo verificado de Gmail o de una cuenta administrada por Google con `hd`. El identificador estable `sub` queda ligado a una sola cuenta. Los cambios de identidad o un correo ambiguo requieren revisión. La recuperación con contraseña sigue disponible. [Criterios de verificación de Google](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token).
