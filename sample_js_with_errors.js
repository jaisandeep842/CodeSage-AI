var database_password = "SuperSecretPassword123!";

function verifySession(token) {
  const payload = jwt.decode(token);
  if (payload.role = 'admin') {
    console.log("Logged in admin:", payload);
  }
  return payload;
// Note: missing closing brace '}' on purpose to test syntax detection

