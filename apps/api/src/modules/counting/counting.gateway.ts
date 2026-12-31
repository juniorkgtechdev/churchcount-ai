import { WebSocketGateway, WebSocketServer, SubscribeMessage, MessageBody, ConnectedSocket } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Injectable } from '@nestjs/common';

export interface LiveCountPayload {
  serviceSessionId: string;
  entranceId: string;
  category: string;
  classificationSource: string;
  totals: {
    totalCount: number;
    adultCount: number;
    childCount: number;
    staffCount: number;
    musicianCount: number;
  };
  countedAt: string;
}

@Injectable()
@WebSocketGateway({
  cors: { origin: '*' },
  namespace: '/counting',
})
export class CountingGateway {
  @WebSocketServer()
  server!: Server;

  @SubscribeMessage('join-church')
  handleJoinChurch(@MessageBody() data: { churchId: string }, @ConnectedSocket() client: Socket) {
    if (data?.churchId) {
      client.join(`church:${data.churchId}`);
    }
    return { joined: data?.churchId };
  }

  emitCountUpdate(churchId: string, payload: LiveCountPayload) {
    if (this.server) {
      this.server.to(`church:${churchId}`).emit('count:updated', payload);
    }
  }
}
