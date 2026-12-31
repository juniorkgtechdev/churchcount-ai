import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

class ChurchCountApiClient {
  ChurchCountApiClient({String? baseUrl})
      : baseUrl = baseUrl ?? const String.fromEnvironment('API_URL', defaultValue: 'http://10.0.2.2:3001/api/v1');

  final String baseUrl;

  Future<Map<String, dynamic>> login(String email, String password) async {
    final res = await http.post(
      Uri.parse('$baseUrl/auth/login'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'email': email, 'password': password}),
    );
    if (res.statusCode != 200 && res.statusCode != 201) {
      throw Exception('Falha no login (${res.statusCode})');
    }
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('access_token', data['accessToken'] as String);
    await prefs.setString('user_json', jsonEncode(data['user']));
    return data;
  }

  Future<Map<String, String>> _authHeaders() async {
    final prefs = await SharedPreferences.getInstance();
    final token = prefs.getString('access_token');
    return {
      'Content-Type': 'application/json',
      if (token != null) 'Authorization': 'Bearer $token',
    };
  }

  Future<Map<String, dynamic>> fetchDashboard() async {
    final res = await http.get(Uri.parse('$baseUrl/reports/dashboard'), headers: await _authHeaders());
    if (res.statusCode != 200) throw Exception('Erro ao carregar painel');
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<List<dynamic>> fetchMySchedules() async {
    final res = await http.get(Uri.parse('$baseUrl/musicians/my-schedules'), headers: await _authHeaders());
    if (res.statusCode != 200) throw Exception('Erro ao carregar escalas');
    return jsonDecode(res.body) as List<dynamic>;
  }

  Future<void> respondMusicianSchedule(String scheduleId, String status) async {
    final res = await http.patch(
      Uri.parse('$baseUrl/musicians/schedules/$scheduleId/respond'),
      headers: await _authHeaders(),
      body: jsonEncode({'status': status}),
    );
    if (res.statusCode != 200) throw Exception('Erro ao atualizar confirmação');
  }
}
