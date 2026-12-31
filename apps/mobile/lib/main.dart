import 'package:flutter/material.dart';
import 'core/api_client.dart';

void main() {
  runApp(const ChurchCountApp());
}

class ChurchCountApp extends StatelessWidget {
  const ChurchCountApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'ChurchCount AI',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF059669)),
        useMaterial3: true,
      ),
      home: const LoginScreen(),
    );
  }
}

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _emailCtrl = TextEditingController(text: 'musico@igrejacentral.org.br');
  final _passCtrl = TextEditingController();
  final _api = ChurchCountApiClient();
  bool _loading = false;
  String? _error;

  Future<void> _submit() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final result = await _api.login(_emailCtrl.text.trim(), _passCtrl.text);
      if (!mounted) return;
      Navigator.of(context).pushReplacement(
        MaterialPageRoute(
          builder: (_) => HomeShell(user: result['user'] as Map<String, dynamic>, api: _api),
        ),
      );
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 420),
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Icon(Icons.verified_user_rounded, size: 48, color: Color(0xFF059669)),
                  const SizedBox(height: 12),
                  const Text('ChurchCount AI', textAlign: TextAlign.center, style: TextStyle(fontSize: 24, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 4),
                  const Text('Escalas, cultos e frequência em tempo real', textAlign: TextAlign.center),
                  const SizedBox(height: 28),
                  TextField(controller: _emailCtrl, decoration: const InputDecoration(labelText: 'E-mail', border: OutlineInputBorder())),
                  const SizedBox(height: 12),
                  TextField(controller: _passCtrl, obscureText: true, decoration: const InputDecoration(labelText: 'Senha', border: OutlineInputBorder())),
                  if (_error != null) ...[
                    const SizedBox(height: 12),
                    Text(_error!, style: const TextStyle(color: Colors.red)),
                  ],
                  const SizedBox(height: 20),
                  FilledButton(
                    onPressed: _loading ? null : _submit,
                    child: Text(_loading ? 'Entrando...' : 'Entrar'),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class HomeShell extends StatefulWidget {
  const HomeShell({super.key, required this.user, required this.api});

  final Map<String, dynamic> user;
  final ChurchCountApiClient api;

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  List<dynamic> _schedules = [];
  String? _status;

  @override
  void initState() {
    super.initState();
    _loadSchedules();
  }

  Future<void> _loadSchedules() async {
    try {
      final list = await widget.api.fetchMySchedules();
      if (mounted) setState(() => _schedules = list);
    } catch (e) {
      if (mounted) setState(() => _status = e.toString());
    }
  }

  Future<void> _respond(String id, String status) async {
    await widget.api.respondMusicianSchedule(id, status);
    await _loadSchedules();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text('Olá, ${widget.user['fullName'] ?? 'Membro'}')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          const Text('Minhas Escalas', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600)),
          const SizedBox(height: 8),
          if (_status != null) Text(_status!, style: const TextStyle(color: Colors.red)),
          if (_schedules.isEmpty)
            const Card(child: Padding(padding: EdgeInsets.all(16), child: Text('Nenhuma escala atribuída no momento.'))),
          for (final item in _schedules)
            Card(
              child: ListTile(
                title: Text(item['serviceSession']?['title']?.toString() ?? 'Culto'),
                subtitle: Text('Instrumento: ${item['instrument']?['name'] ?? '-'} · Status: ${item['status']}'),
                trailing: Wrap(
                  spacing: 6,
                  children: [
                    TextButton(onPressed: () => _respond(item['id'], 'CONFIRMED'), child: const Text('Confirmar')),
                    TextButton(onPressed: () => _respond(item['id'], 'DECLINED'), child: const Text('Recusar')),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}
