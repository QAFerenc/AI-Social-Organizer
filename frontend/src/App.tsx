import { useState } from 'react';
import './App.css';

interface HealthResponse {
  status: string;
  application: string;
  version: string;
  backend: string;
  timestamp: string;
}

function App() {
  const [health, setHealth] =
    useState<HealthResponse | null>(null);

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function checkBackend() {
    setLoading(true);
    setError('');
    setHealth(null);

    try {
      const response = await fetch(
        'http://localhost:3000/health'
      );

      if (!response.ok) {
        throw new Error(`HTTP error: ${response.status}`);
      }

      const data: HealthResponse = await response.json();

      setHealth(data);
    } catch {
      setError('Cannot connect to the backend.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="container">
      <h1>AI Social Organizer</h1>

      <p>
        Intelligent personal and social scheduling assistant
      </p>

      <section className="panel">
        <h2>System Status</h2>

        <button onClick={checkBackend} disabled={loading}>
          {loading ? 'Checking...' : 'Check Backend'}
        </button>

        {error && (
          <p className="error">{error}</p>
        )}

        {health && (
          <div className="result">
            <p>Status: {health.status}</p>
            <p>Application: {health.application}</p>
            <p>Version: {health.version}</p>
            <p>Backend: {health.backend}</p>
            <p>Timestamp: {health.timestamp}</p>
          </div>
        )}
      </section>

      <footer>AI Social Organizer — Version 1.0.0</footer>
    </main>
  );
}

export default App;