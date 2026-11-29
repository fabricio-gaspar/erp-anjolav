export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      agenda_recorrencia_operacoes: {
        Row: {
          cliente_id: string
          created_at: string
          criado_por: string
          id: string
          idempotency_key: string
          request_fingerprint: string
          resultado: Json
          tenant_id: string
        }
        Insert: {
          cliente_id: string
          created_at?: string
          criado_por: string
          id?: string
          idempotency_key: string
          request_fingerprint: string
          resultado?: Json
          tenant_id: string
        }
        Update: {
          cliente_id?: string
          created_at?: string
          criado_por?: string
          id?: string
          idempotency_key?: string
          request_fingerprint?: string
          resultado?: Json
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agenda_recorrencia_operacoes_cliente_fk"
            columns: ["cliente_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "agenda_recorrencia_operacoes_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      agendamentos: {
        Row: {
          cliente_id: string
          created_at: string
          data: string
          frequencia: string | null
          gerado_por_configuracao_cliente: boolean
          horario: string | null
          id: string
          motorista_id: string | null
          observacoes: string | null
          operation_type: Database["public"]["Enums"]["operation_type"] | null
          recorrente: boolean | null
          status: string | null
          tenant_id: string
          tipo: string
          unidade_id: string | null
          updated_at: string
        }
        Insert: {
          cliente_id: string
          created_at?: string
          data: string
          frequencia?: string | null
          gerado_por_configuracao_cliente?: boolean
          horario?: string | null
          id?: string
          motorista_id?: string | null
          observacoes?: string | null
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          recorrente?: boolean | null
          status?: string | null
          tenant_id?: string
          tipo: string
          unidade_id?: string | null
          updated_at?: string
        }
        Update: {
          cliente_id?: string
          created_at?: string
          data?: string
          frequencia?: string | null
          gerado_por_configuracao_cliente?: boolean
          horario?: string | null
          id?: string
          motorista_id?: string | null
          observacoes?: string | null
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          recorrente?: boolean | null
          status?: string | null
          tenant_id?: string
          tipo?: string
          unidade_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "agendamentos_unidade_id_fkey"
            columns: ["unidade_id"]
            isOneToOne: false
            referencedRelation: "unidades"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_agendamentos_cliente"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_agendamentos_motorista"
            columns: ["motorista_id"]
            isOneToOne: false
            referencedRelation: "motoristas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_7783aa2fc413cdbbba51"
            columns: ["motorista_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "motoristas"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_779ace23a09d07ca9c8e"
            columns: ["cliente_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      area_permissoes: {
        Row: {
          area: string
          created_at: string | null
          id: string
          tenant_id: string
          user_id: string
        }
        Insert: {
          area: string
          created_at?: string | null
          id?: string
          tenant_id?: string
          user_id: string
        }
        Update: {
          area?: string
          created_at?: string | null
          id?: string
          tenant_id?: string
          user_id?: string
        }
        Relationships: []
      }
      asaas_charges: {
        Row: {
          asaas_id: string | null
          bank_slip_url: string | null
          billing_type: string
          categoria_id: string | null
          centro_custo_id: string | null
          cliente_id: string | null
          created_at: string
          customer_cpf_cnpj: string | null
          customer_email: string | null
          customer_name: string
          description: string
          due_date: string
          external_reference: string | null
          id: string
          invoice_url: string | null
          paid_at: string | null
          pix_copy_paste: string | null
          pix_qr_code: string | null
          status: string
          tenant_id: string
          updated_at: string
          value: number
        }
        Insert: {
          asaas_id?: string | null
          bank_slip_url?: string | null
          billing_type: string
          categoria_id?: string | null
          centro_custo_id?: string | null
          cliente_id?: string | null
          created_at?: string
          customer_cpf_cnpj?: string | null
          customer_email?: string | null
          customer_name: string
          description: string
          due_date: string
          external_reference?: string | null
          id?: string
          invoice_url?: string | null
          paid_at?: string | null
          pix_copy_paste?: string | null
          pix_qr_code?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
          value: number
        }
        Update: {
          asaas_id?: string | null
          bank_slip_url?: string | null
          billing_type?: string
          categoria_id?: string | null
          centro_custo_id?: string | null
          cliente_id?: string | null
          created_at?: string
          customer_cpf_cnpj?: string | null
          customer_email?: string | null
          customer_name?: string
          description?: string
          due_date?: string
          external_reference?: string | null
          id?: string
          invoice_url?: string | null
          paid_at?: string | null
          pix_copy_paste?: string | null
          pix_qr_code?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "asaas_charges_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias_financeiras"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asaas_charges_centro_custo_id_fkey"
            columns: ["centro_custo_id"]
            isOneToOne: false
            referencedRelation: "centros_custo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asaas_charges_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_52989ee2018986752503"
            columns: ["centro_custo_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "centros_custo"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_632338268748f60f1b86"
            columns: ["categoria_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "categorias_financeiras"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_bfaa5c1f7672beaf615a"
            columns: ["cliente_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      asaas_webhook_events: {
        Row: {
          attempt_count: number
          charge_id: string | null
          dead_lettered_at: string | null
          event_type: string
          id: string
          last_error: string | null
          last_error_code: string | null
          locked_at: string | null
          next_attempt_at: string | null
          payload: Json
          payment_id: string | null
          processed_at: string | null
          processing_status: string
          received_at: string
          tenant_id: string
        }
        Insert: {
          attempt_count?: number
          charge_id?: string | null
          dead_lettered_at?: string | null
          event_type: string
          id?: string
          last_error?: string | null
          last_error_code?: string | null
          locked_at?: string | null
          next_attempt_at?: string | null
          payload: Json
          payment_id?: string | null
          processed_at?: string | null
          processing_status?: string
          received_at?: string
          tenant_id?: string
        }
        Update: {
          attempt_count?: number
          charge_id?: string | null
          dead_lettered_at?: string | null
          event_type?: string
          id?: string
          last_error?: string | null
          last_error_code?: string | null
          locked_at?: string | null
          next_attempt_at?: string | null
          payload?: Json
          payment_id?: string | null
          processed_at?: string | null
          processing_status?: string
          received_at?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "asaas_webhook_events_charge_id_fkey"
            columns: ["charge_id"]
            isOneToOne: false
            referencedRelation: "asaas_charges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_5faf5544b9c42cbd70bc"
            columns: ["charge_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "asaas_charges"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      audit_events: {
        Row: {
          action: string
          actor_id: string | null
          entity_id: string | null
          entity_schema: string
          entity_table: string
          id: string
          new_data: Json | null
          occurred_at: string
          old_data: Json | null
          operation_type: Database["public"]["Enums"]["operation_type"] | null
          tenant_id: string
          unidade_id: string | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          entity_id?: string | null
          entity_schema: string
          entity_table: string
          id?: string
          new_data?: Json | null
          occurred_at?: string
          old_data?: Json | null
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          tenant_id: string
          unidade_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          entity_id?: string | null
          entity_schema?: string
          entity_table?: string
          id?: string
          new_data?: Json | null
          occurred_at?: string
          old_data?: Json | null
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          tenant_id?: string
          unidade_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audit_events_unidade_id_fkey"
            columns: ["unidade_id"]
            isOneToOne: false
            referencedRelation: "unidades"
            referencedColumns: ["id"]
          },
        ]
      }
      automacoes_config: {
        Row: {
          ativo: boolean | null
          configuracao: Json | null
          created_at: string | null
          id: string
          proxima_execucao: string | null
          tenant_id: string
          tipo: string
          ultima_execucao: string | null
          updated_at: string | null
        }
        Insert: {
          ativo?: boolean | null
          configuracao?: Json | null
          created_at?: string | null
          id?: string
          proxima_execucao?: string | null
          tenant_id?: string
          tipo: string
          ultima_execucao?: string | null
          updated_at?: string | null
        }
        Update: {
          ativo?: boolean | null
          configuracao?: Json | null
          created_at?: string | null
          id?: string
          proxima_execucao?: string | null
          tenant_id?: string
          tipo?: string
          ultima_execucao?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      beneficios_catalogo: {
        Row: {
          ativo: boolean
          cor: string
          created_at: string
          id: string
          nome: string
          ordem: number
          tenant_id: string
          updated_at: string
          versao: number
        }
        Insert: {
          ativo?: boolean
          cor?: string
          created_at?: string
          id?: string
          nome: string
          ordem?: number
          tenant_id?: string
          updated_at?: string
          versao?: number
        }
        Update: {
          ativo?: boolean
          cor?: string
          created_at?: string
          id?: string
          nome?: string
          ordem?: number
          tenant_id?: string
          updated_at?: string
          versao?: number
        }
        Relationships: []
      }
      caixa_movimentacoes: {
        Row: {
          caixa_id: string
          categoria: string | null
          categoria_id: string | null
          centro_custo_id: string | null
          cliente_id: string | null
          created_at: string
          criado_por: string | null
          descricao: string | null
          evento_pagamento: string | null
          forma_pagamento: string | null
          id: string
          ocorrido_em: string
          operation_type: Database["public"]["Enums"]["operation_type"] | null
          ordem_servico_id: string | null
          pdv_pagamento_id: string | null
          referencia: string | null
          responsavel_nome: string | null
          tenant_id: string
          tipo: string
          valor: number
        }
        Insert: {
          caixa_id: string
          categoria?: string | null
          categoria_id?: string | null
          centro_custo_id?: string | null
          cliente_id?: string | null
          created_at?: string
          criado_por?: string | null
          descricao?: string | null
          evento_pagamento?: string | null
          forma_pagamento?: string | null
          id?: string
          ocorrido_em?: string
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          ordem_servico_id?: string | null
          pdv_pagamento_id?: string | null
          referencia?: string | null
          responsavel_nome?: string | null
          tenant_id?: string
          tipo: string
          valor: number
        }
        Update: {
          caixa_id?: string
          categoria?: string | null
          categoria_id?: string | null
          centro_custo_id?: string | null
          cliente_id?: string | null
          created_at?: string
          criado_por?: string | null
          descricao?: string | null
          evento_pagamento?: string | null
          forma_pagamento?: string | null
          id?: string
          ocorrido_em?: string
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          ordem_servico_id?: string | null
          pdv_pagamento_id?: string | null
          referencia?: string | null
          responsavel_nome?: string | null
          tenant_id?: string
          tipo?: string
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "caixa_movimentacoes_caixa_id_fkey"
            columns: ["caixa_id"]
            isOneToOne: false
            referencedRelation: "caixas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "caixa_movimentacoes_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias_financeiras"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "caixa_movimentacoes_centro_custo_id_fkey"
            columns: ["centro_custo_id"]
            isOneToOne: false
            referencedRelation: "centros_custo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "caixa_movimentacoes_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "caixa_movimentacoes_ordem_servico_id_fkey"
            columns: ["ordem_servico_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "caixa_movimentacoes_pdv_pagamento_id_fkey"
            columns: ["pdv_pagamento_id"]
            isOneToOne: false
            referencedRelation: "pdv_pagamentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_0b15e20df014aef48175"
            columns: ["ordem_servico_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_1a7f5be054f8a00693e2"
            columns: ["centro_custo_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "centros_custo"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_225c1a84b44e83d198ff"
            columns: ["categoria_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "categorias_financeiras"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_264030ed3e53cc48fb82"
            columns: ["cliente_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_35f0dc727c0126356b8f"
            columns: ["pdv_pagamento_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "pdv_pagamentos"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_6a38cc66dde9ed6f05ca"
            columns: ["caixa_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "caixas"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      caixas: {
        Row: {
          aberto_por: string | null
          created_at: string
          data_abertura: string
          data_fechamento: string | null
          diferenca: number | null
          fechado_por: string | null
          fechamento_resumo: Json
          id: string
          identificador_caixa: string
          modelo: string
          observacoes: string | null
          operador: string
          operador_id: string | null
          operation_type: Database["public"]["Enums"]["operation_type"] | null
          status: string
          tenant_id: string
          unidade_id: string | null
          updated_at: string
          valor_abertura: number
          valor_contado: number | null
          valor_esperado: number
          valor_reforcos: number
          valor_sangrias: number
          valor_vendas: number
        }
        Insert: {
          aberto_por?: string | null
          created_at?: string
          data_abertura?: string
          data_fechamento?: string | null
          diferenca?: number | null
          fechado_por?: string | null
          fechamento_resumo?: Json
          id?: string
          identificador_caixa?: string
          modelo?: string
          observacoes?: string | null
          operador: string
          operador_id?: string | null
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          status?: string
          tenant_id?: string
          unidade_id?: string | null
          updated_at?: string
          valor_abertura?: number
          valor_contado?: number | null
          valor_esperado?: number
          valor_reforcos?: number
          valor_sangrias?: number
          valor_vendas?: number
        }
        Update: {
          aberto_por?: string | null
          created_at?: string
          data_abertura?: string
          data_fechamento?: string | null
          diferenca?: number | null
          fechado_por?: string | null
          fechamento_resumo?: Json
          id?: string
          identificador_caixa?: string
          modelo?: string
          observacoes?: string | null
          operador?: string
          operador_id?: string | null
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          status?: string
          tenant_id?: string
          unidade_id?: string | null
          updated_at?: string
          valor_abertura?: number
          valor_contado?: number | null
          valor_esperado?: number
          valor_reforcos?: number
          valor_sangrias?: number
          valor_vendas?: number
        }
        Relationships: [
          {
            foreignKeyName: "caixas_operador_id_fkey"
            columns: ["operador_id"]
            isOneToOne: false
            referencedRelation: "funcionarios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "caixas_unidade_id_fkey"
            columns: ["unidade_id"]
            isOneToOne: false
            referencedRelation: "unidades"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_19d1bcc2a05319ce48fb"
            columns: ["operador_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "funcionarios"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      categorias_financeiras: {
        Row: {
          ativo: boolean
          cor: string | null
          created_at: string
          id: string
          nome: string
          ordem: number
          tenant_id: string
          tipo: string
          updated_at: string
        }
        Insert: {
          ativo?: boolean
          cor?: string | null
          created_at?: string
          id?: string
          nome: string
          ordem?: number
          tenant_id?: string
          tipo: string
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          cor?: string | null
          created_at?: string
          id?: string
          nome?: string
          ordem?: number
          tenant_id?: string
          tipo?: string
          updated_at?: string
        }
        Relationships: []
      }
      centros_custo: {
        Row: {
          ativo: boolean
          created_at: string
          descricao: string | null
          id: string
          nome: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          ativo?: boolean
          created_at?: string
          descricao?: string | null
          id?: string
          nome: string
          tenant_id?: string
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          created_at?: string
          descricao?: string | null
          id?: string
          nome?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      cliente_operacoes: {
        Row: {
          ativo: boolean
          cliente_id: string
          created_at: string
          id: string
          operation_type: Database["public"]["Enums"]["operation_type"]
          padrao: boolean
          tenant_id: string
          updated_at: string
        }
        Insert: {
          ativo?: boolean
          cliente_id: string
          created_at?: string
          id?: string
          operation_type: Database["public"]["Enums"]["operation_type"]
          padrao?: boolean
          tenant_id: string
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          cliente_id?: string
          created_at?: string
          id?: string
          operation_type?: Database["public"]["Enums"]["operation_type"]
          padrao?: boolean
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cliente_operacoes_cliente_tenant_fkey"
            columns: ["cliente_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "cliente_operacoes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      clientes: {
        Row: {
          ativo: boolean
          classificacao: string
          contato: string | null
          cpf_cnpj: string | null
          created_at: string
          email: string | null
          id: string
          inscricao_estadual: string | null
          inscricao_municipal: string | null
          nome_fantasia: string | null
          observacoes: string | null
          operation_type: Database["public"]["Enums"]["operation_type"] | null
          razao_social: string
          regime_tributario: string | null
          tabela_preco_tipo: string
          telefone: string | null
          telefone2: string | null
          tenant_id: string
          tipo_pessoa: string
          unidade_id: string | null
          updated_at: string
          whatsapp_opt_out: boolean
        }
        Insert: {
          ativo?: boolean
          classificacao?: string
          contato?: string | null
          cpf_cnpj?: string | null
          created_at?: string
          email?: string | null
          id?: string
          inscricao_estadual?: string | null
          inscricao_municipal?: string | null
          nome_fantasia?: string | null
          observacoes?: string | null
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          razao_social: string
          regime_tributario?: string | null
          tabela_preco_tipo?: string
          telefone?: string | null
          telefone2?: string | null
          tenant_id?: string
          tipo_pessoa?: string
          unidade_id?: string | null
          updated_at?: string
          whatsapp_opt_out?: boolean
        }
        Update: {
          ativo?: boolean
          classificacao?: string
          contato?: string | null
          cpf_cnpj?: string | null
          created_at?: string
          email?: string | null
          id?: string
          inscricao_estadual?: string | null
          inscricao_municipal?: string | null
          nome_fantasia?: string | null
          observacoes?: string | null
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          razao_social?: string
          regime_tributario?: string | null
          tabela_preco_tipo?: string
          telefone?: string | null
          telefone2?: string | null
          tenant_id?: string
          tipo_pessoa?: string
          unidade_id?: string | null
          updated_at?: string
          whatsapp_opt_out?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "clientes_unidade_id_fkey"
            columns: ["unidade_id"]
            isOneToOne: false
            referencedRelation: "unidades"
            referencedColumns: ["id"]
          },
        ]
      }
      configuracoes_cliente: {
        Row: {
          cliente_id: string
          codigo_acesso: string | null
          created_at: string
          dias_entrega: string[] | null
          dias_retirada: string[] | null
          entrega_ativa: boolean
          frequencia: string | null
          horario_entrega: string | null
          horario_retirada: string | null
          id: string
          link_acesso: string | null
          portal_ativo: boolean
          portal_expira_em: string | null
          portal_revogado_em: string | null
          retirada_ativa: boolean
          tenant_id: string
          tipo_relatorio: string | null
          updated_at: string
        }
        Insert: {
          cliente_id: string
          codigo_acesso?: string | null
          created_at?: string
          dias_entrega?: string[] | null
          dias_retirada?: string[] | null
          entrega_ativa?: boolean
          frequencia?: string | null
          horario_entrega?: string | null
          horario_retirada?: string | null
          id?: string
          link_acesso?: string | null
          portal_ativo?: boolean
          portal_expira_em?: string | null
          portal_revogado_em?: string | null
          retirada_ativa?: boolean
          tenant_id?: string
          tipo_relatorio?: string | null
          updated_at?: string
        }
        Update: {
          cliente_id?: string
          codigo_acesso?: string | null
          created_at?: string
          dias_entrega?: string[] | null
          dias_retirada?: string[] | null
          entrega_ativa?: boolean
          frequencia?: string | null
          horario_entrega?: string | null
          horario_retirada?: string | null
          id?: string
          link_acesso?: string | null
          portal_ativo?: boolean
          portal_expira_em?: string | null
          portal_revogado_em?: string | null
          retirada_ativa?: boolean
          tenant_id?: string
          tipo_relatorio?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_configuracoes_cliente_cliente"
            columns: ["cliente_id"]
            isOneToOne: true
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_3c2f6fad3312dfcf16ef"
            columns: ["cliente_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      configuracoes_fiscais: {
        Row: {
          aliquota_iss: number | null
          ambiente: string | null
          ativo: boolean
          certificado_url: string | null
          cnpj: string | null
          codigo_municipio_ibge: string | null
          codigo_servico: string | null
          created_at: string
          credencial_ref: string | null
          credencial_status: string
          csc_dados: Json | null
          emitir_automaticamente: boolean
          endereco: Json | null
          homologado_em: string | null
          homologado_por: string | null
          id: string
          inscricao_estadual: string | null
          inscricao_municipal: string | null
          modo_emissao: string | null
          nome: string
          operation_type: Database["public"]["Enums"]["operation_type"] | null
          provedor_nfse: string
          razao_social: string | null
          regime_tributario: string | null
          senha_certificado_encrypted: string | null
          series_numeracao: Json | null
          tenant_id: string
          updated_at: string
          url_api_nfse: string | null
          urls_webservice: Json | null
          validade_certificado: string | null
        }
        Insert: {
          aliquota_iss?: number | null
          ambiente?: string | null
          ativo?: boolean
          certificado_url?: string | null
          cnpj?: string | null
          codigo_municipio_ibge?: string | null
          codigo_servico?: string | null
          created_at?: string
          credencial_ref?: string | null
          credencial_status?: string
          csc_dados?: Json | null
          emitir_automaticamente?: boolean
          endereco?: Json | null
          homologado_em?: string | null
          homologado_por?: string | null
          id?: string
          inscricao_estadual?: string | null
          inscricao_municipal?: string | null
          modo_emissao?: string | null
          nome: string
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          provedor_nfse?: string
          razao_social?: string | null
          regime_tributario?: string | null
          senha_certificado_encrypted?: string | null
          series_numeracao?: Json | null
          tenant_id?: string
          updated_at?: string
          url_api_nfse?: string | null
          urls_webservice?: Json | null
          validade_certificado?: string | null
        }
        Update: {
          aliquota_iss?: number | null
          ambiente?: string | null
          ativo?: boolean
          certificado_url?: string | null
          cnpj?: string | null
          codigo_municipio_ibge?: string | null
          codigo_servico?: string | null
          created_at?: string
          credencial_ref?: string | null
          credencial_status?: string
          csc_dados?: Json | null
          emitir_automaticamente?: boolean
          endereco?: Json | null
          homologado_em?: string | null
          homologado_por?: string | null
          id?: string
          inscricao_estadual?: string | null
          inscricao_municipal?: string | null
          modo_emissao?: string | null
          nome?: string
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          provedor_nfse?: string
          razao_social?: string | null
          regime_tributario?: string | null
          senha_certificado_encrypted?: string | null
          series_numeracao?: Json | null
          tenant_id?: string
          updated_at?: string
          url_api_nfse?: string | null
          urls_webservice?: Json | null
          validade_certificado?: string | null
        }
        Relationships: []
      }
      configuracoes_gerais: {
        Row: {
          banco_agencia: string | null
          banco_conta: string | null
          banco_nome: string | null
          banco_titular: string | null
          caixa_horario_fechamento: string | null
          cor_primaria: string | null
          created_at: string
          endereco_bairro: string | null
          endereco_cep: string | null
          endereco_cidade: string | null
          endereco_complemento: string | null
          endereco_latitude: number | null
          endereco_logradouro: string | null
          endereco_longitude: number | null
          endereco_numero: string | null
          endereco_uf: string | null
          faturamento_boleto_ativo: boolean
          faturamento_email_ativo: boolean
          faturamento_limite_rols: number
          faturamento_nfse_ativo: boolean
          faturamento_relatorios_ativo: boolean
          faturamento_whatsapp_ativo: boolean
          id: string
          logo_url: string | null
          nome_empresa: string | null
          pdv_template_theme: string
          pix_chave: string | null
          pix_tipo_chave: string | null
          template_boleto: string | null
          template_pix: string | null
          template_transferencia: string | null
          tenant_id: string
          updated_at: string
          whatsapp_numero: string | null
        }
        Insert: {
          banco_agencia?: string | null
          banco_conta?: string | null
          banco_nome?: string | null
          banco_titular?: string | null
          caixa_horario_fechamento?: string | null
          cor_primaria?: string | null
          created_at?: string
          endereco_bairro?: string | null
          endereco_cep?: string | null
          endereco_cidade?: string | null
          endereco_complemento?: string | null
          endereco_latitude?: number | null
          endereco_logradouro?: string | null
          endereco_longitude?: number | null
          endereco_numero?: string | null
          endereco_uf?: string | null
          faturamento_boleto_ativo?: boolean
          faturamento_email_ativo?: boolean
          faturamento_limite_rols?: number
          faturamento_nfse_ativo?: boolean
          faturamento_relatorios_ativo?: boolean
          faturamento_whatsapp_ativo?: boolean
          id?: string
          logo_url?: string | null
          nome_empresa?: string | null
          pdv_template_theme?: string
          pix_chave?: string | null
          pix_tipo_chave?: string | null
          template_boleto?: string | null
          template_pix?: string | null
          template_transferencia?: string | null
          tenant_id?: string
          updated_at?: string
          whatsapp_numero?: string | null
        }
        Update: {
          banco_agencia?: string | null
          banco_conta?: string | null
          banco_nome?: string | null
          banco_titular?: string | null
          caixa_horario_fechamento?: string | null
          cor_primaria?: string | null
          created_at?: string
          endereco_bairro?: string | null
          endereco_cep?: string | null
          endereco_cidade?: string | null
          endereco_complemento?: string | null
          endereco_latitude?: number | null
          endereco_logradouro?: string | null
          endereco_longitude?: number | null
          endereco_numero?: string | null
          endereco_uf?: string | null
          faturamento_boleto_ativo?: boolean
          faturamento_email_ativo?: boolean
          faturamento_limite_rols?: number
          faturamento_nfse_ativo?: boolean
          faturamento_relatorios_ativo?: boolean
          faturamento_whatsapp_ativo?: boolean
          id?: string
          logo_url?: string | null
          nome_empresa?: string | null
          pdv_template_theme?: string
          pix_chave?: string | null
          pix_tipo_chave?: string | null
          template_boleto?: string | null
          template_pix?: string | null
          template_transferencia?: string | null
          tenant_id?: string
          updated_at?: string
          whatsapp_numero?: string | null
        }
        Relationships: []
      }
      configuracoes_pagamento_cliente: {
        Row: {
          cliente_id: string
          cnpj_emissor_id: string | null
          condicao_pagamento: string | null
          created_at: string
          descricao_nf_id: string | null
          dia_fechamento: number | null
          dia_vencimento: number | null
          faturamento_data_base: string | null
          forma_pagamento: string | null
          id: string
          listar_itens_detalhados: boolean | null
          observacao_faturamento: string | null
          prazo_apos_emissao_dias: number | null
          tenant_id: string
          tipo_faturamento: string | null
          updated_at: string
        }
        Insert: {
          cliente_id: string
          cnpj_emissor_id?: string | null
          condicao_pagamento?: string | null
          created_at?: string
          descricao_nf_id?: string | null
          dia_fechamento?: number | null
          dia_vencimento?: number | null
          faturamento_data_base?: string | null
          forma_pagamento?: string | null
          id?: string
          listar_itens_detalhados?: boolean | null
          observacao_faturamento?: string | null
          prazo_apos_emissao_dias?: number | null
          tenant_id?: string
          tipo_faturamento?: string | null
          updated_at?: string
        }
        Update: {
          cliente_id?: string
          cnpj_emissor_id?: string | null
          condicao_pagamento?: string | null
          created_at?: string
          descricao_nf_id?: string | null
          dia_fechamento?: number | null
          dia_vencimento?: number | null
          faturamento_data_base?: string | null
          forma_pagamento?: string | null
          id?: string
          listar_itens_detalhados?: boolean | null
          observacao_faturamento?: string | null
          prazo_apos_emissao_dias?: number | null
          tenant_id?: string
          tipo_faturamento?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "configuracoes_pagamento_cliente_cnpj_emissor_id_fkey"
            columns: ["cnpj_emissor_id"]
            isOneToOne: false
            referencedRelation: "configuracoes_fiscais"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "configuracoes_pagamento_cliente_descricao_nf_id_fkey"
            columns: ["descricao_nf_id"]
            isOneToOne: false
            referencedRelation: "descricoes_servicos_fiscais"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_configuracoes_pagamento_cliente"
            columns: ["cliente_id"]
            isOneToOne: true
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_257730dbcc2c23645511"
            columns: ["cliente_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_727a0d1f12811d394edb"
            columns: ["descricao_nf_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "descricoes_servicos_fiscais"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_b9869978d5b9a27c1bb8"
            columns: ["cnpj_emissor_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "configuracoes_fiscais"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      contas_pagar: {
        Row: {
          atualizado_por: string | null
          cancelado_em: string | null
          cancelado_por: string | null
          cancelamento_motivo: string | null
          categoria: string | null
          categoria_id: string | null
          centro_custo_id: string | null
          created_at: string
          criado_por: string | null
          data_pagamento: string | null
          descricao: string
          fornecedor: string | null
          fornecedor_id: string | null
          id: string
          observacoes: string | null
          status: string
          tenant_id: string
          updated_at: string
          valor: number
          valor_pago: number
          vencimento: string
          versao: number
        }
        Insert: {
          atualizado_por?: string | null
          cancelado_em?: string | null
          cancelado_por?: string | null
          cancelamento_motivo?: string | null
          categoria?: string | null
          categoria_id?: string | null
          centro_custo_id?: string | null
          created_at?: string
          criado_por?: string | null
          data_pagamento?: string | null
          descricao: string
          fornecedor?: string | null
          fornecedor_id?: string | null
          id?: string
          observacoes?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
          valor: number
          valor_pago?: number
          vencimento: string
          versao?: number
        }
        Update: {
          atualizado_por?: string | null
          cancelado_em?: string | null
          cancelado_por?: string | null
          cancelamento_motivo?: string | null
          categoria?: string | null
          categoria_id?: string | null
          centro_custo_id?: string | null
          created_at?: string
          criado_por?: string | null
          data_pagamento?: string | null
          descricao?: string
          fornecedor?: string | null
          fornecedor_id?: string | null
          id?: string
          observacoes?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
          valor?: number
          valor_pago?: number
          vencimento?: string
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "contas_pagar_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias_financeiras"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contas_pagar_centro_custo_id_fkey"
            columns: ["centro_custo_id"]
            isOneToOne: false
            referencedRelation: "centros_custo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contas_pagar_fornecedor_id_fkey"
            columns: ["fornecedor_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_81fe4a3d22e0353a14e2"
            columns: ["centro_custo_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "centros_custo"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_a4658fb255da5107c1c2"
            columns: ["fornecedor_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_b25d16666362d6315151"
            columns: ["categoria_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "categorias_financeiras"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      contas_pagar_operacoes: {
        Row: {
          conta_pagar_id: string
          created_at: string
          criado_por: string | null
          dados: Json
          id: string
          idempotency_key: string
          pagamento_id: string | null
          request_fingerprint: string
          resultado: Json
          tenant_id: string
          tipo: string
        }
        Insert: {
          conta_pagar_id: string
          created_at?: string
          criado_por?: string | null
          dados?: Json
          id?: string
          idempotency_key: string
          pagamento_id?: string | null
          request_fingerprint: string
          resultado?: Json
          tenant_id: string
          tipo: string
        }
        Update: {
          conta_pagar_id?: string
          created_at?: string
          criado_por?: string | null
          dados?: Json
          id?: string
          idempotency_key?: string
          pagamento_id?: string | null
          request_fingerprint?: string
          resultado?: Json
          tenant_id?: string
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "contas_pagar_operacoes_account_tenant_fkey"
            columns: ["conta_pagar_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "contas_pagar"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "contas_pagar_operacoes_payment_tenant_fkey"
            columns: ["pagamento_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "contas_pagar_pagamentos"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "contas_pagar_operacoes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      contas_pagar_pagamentos: {
        Row: {
          conta_pagar_id: string
          created_at: string
          criado_por: string | null
          data_pagamento: string
          forma_pagamento: string
          id: string
          idempotency_key: string
          observacoes: string | null
          referencia: string | null
          request_fingerprint: string
          status: string
          tenant_id: string
          valor: number
        }
        Insert: {
          conta_pagar_id: string
          created_at?: string
          criado_por?: string | null
          data_pagamento: string
          forma_pagamento: string
          id?: string
          idempotency_key: string
          observacoes?: string | null
          referencia?: string | null
          request_fingerprint: string
          status?: string
          tenant_id: string
          valor: number
        }
        Update: {
          conta_pagar_id?: string
          created_at?: string
          criado_por?: string | null
          data_pagamento?: string
          forma_pagamento?: string
          id?: string
          idempotency_key?: string
          observacoes?: string | null
          referencia?: string | null
          request_fingerprint?: string
          status?: string
          tenant_id?: string
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "contas_pagar_pagamentos_account_tenant_fkey"
            columns: ["conta_pagar_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "contas_pagar"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "contas_pagar_pagamentos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      contrato_operacoes: {
        Row: {
          contrato_id: string
          created_at: string
          criado_por: string | null
          dados: Json
          id: string
          idempotency_key: string
          request_fingerprint: string
          resultado: Json
          tenant_id: string
          tipo: string
          versao_anterior: number | null
          versao_nova: number
        }
        Insert: {
          contrato_id: string
          created_at?: string
          criado_por?: string | null
          dados?: Json
          id?: string
          idempotency_key: string
          request_fingerprint: string
          resultado?: Json
          tenant_id: string
          tipo: string
          versao_anterior?: number | null
          versao_nova: number
        }
        Update: {
          contrato_id?: string
          created_at?: string
          criado_por?: string | null
          dados?: Json
          id?: string
          idempotency_key?: string
          request_fingerprint?: string
          resultado?: Json
          tenant_id?: string
          tipo?: string
          versao_anterior?: number | null
          versao_nova?: number
        }
        Relationships: [
          {
            foreignKeyName: "contrato_operacoes_contract_tenant_fkey"
            columns: ["contrato_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "contratos_aluguel"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "contrato_operacoes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      contratos_aluguel: {
        Row: {
          ativo: boolean
          atualizado_por: string | null
          autoriza_faturamento: boolean
          cliente_id: string
          created_at: string
          criado_por: string | null
          data_fim: string | null
          data_inicio: string
          descricao: string
          dia_fechamento: number | null
          dia_vencimento: number
          encerrado_em: string | null
          encerrado_por: string | null
          encerramento_motivo: string | null
          forma_pagamento: string | null
          id: string
          observacoes: string | null
          periodicidade_fechamento: string
          regras_comerciais: string | null
          tenant_id: string
          updated_at: string
          valor_servico: number
          versao: number
        }
        Insert: {
          ativo?: boolean
          atualizado_por?: string | null
          autoriza_faturamento?: boolean
          cliente_id: string
          created_at?: string
          criado_por?: string | null
          data_fim?: string | null
          data_inicio?: string
          descricao?: string
          dia_fechamento?: number | null
          dia_vencimento?: number
          encerrado_em?: string | null
          encerrado_por?: string | null
          encerramento_motivo?: string | null
          forma_pagamento?: string | null
          id?: string
          observacoes?: string | null
          periodicidade_fechamento?: string
          regras_comerciais?: string | null
          tenant_id?: string
          updated_at?: string
          valor_servico?: number
          versao?: number
        }
        Update: {
          ativo?: boolean
          atualizado_por?: string | null
          autoriza_faturamento?: boolean
          cliente_id?: string
          created_at?: string
          criado_por?: string | null
          data_fim?: string | null
          data_inicio?: string
          descricao?: string
          dia_fechamento?: number | null
          dia_vencimento?: number
          encerrado_em?: string | null
          encerrado_por?: string | null
          encerramento_motivo?: string | null
          forma_pagamento?: string | null
          id?: string
          observacoes?: string | null
          periodicidade_fechamento?: string
          regras_comerciais?: string | null
          tenant_id?: string
          updated_at?: string
          valor_servico?: number
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "contratos_aluguel_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_8495891dda9c3cce5d2c"
            columns: ["cliente_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      creditos_fornecedor: {
        Row: {
          created_at: string
          devolucao_id: string
          fornecedor_id: string
          id: string
          pedido_compra_id: string
          status: string
          tenant_id: string
          valor_disponivel: number
          valor_original: number
        }
        Insert: {
          created_at?: string
          devolucao_id: string
          fornecedor_id: string
          id?: string
          pedido_compra_id: string
          status?: string
          tenant_id: string
          valor_disponivel: number
          valor_original: number
        }
        Update: {
          created_at?: string
          devolucao_id?: string
          fornecedor_id?: string
          id?: string
          pedido_compra_id?: string
          status?: string
          tenant_id?: string
          valor_disponivel?: number
          valor_original?: number
        }
        Relationships: [
          {
            foreignKeyName: "creditos_fornecedor_devolucao_id_tenant_id_fkey"
            columns: ["devolucao_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "devolucoes_compra"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "creditos_fornecedor_fornecedor_id_tenant_id_fkey"
            columns: ["fornecedor_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "creditos_fornecedor_pedido_compra_id_tenant_id_fkey"
            columns: ["pedido_compra_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "pedidos_compra"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      descricoes_servicos_fiscais: {
        Row: {
          ativo: boolean
          created_at: string
          descricao: string
          id: string
          tenant_id: string
        }
        Insert: {
          ativo?: boolean
          created_at?: string
          descricao: string
          id?: string
          tenant_id?: string
        }
        Update: {
          ativo?: boolean
          created_at?: string
          descricao?: string
          id?: string
          tenant_id?: string
        }
        Relationships: []
      }
      devolucao_compra_itens: {
        Row: {
          custo_unitario: number
          devolucao_id: string
          id: string
          quantidade: number
          recebimento_item_id: string
          tenant_id: string
        }
        Insert: {
          custo_unitario: number
          devolucao_id: string
          id?: string
          quantidade: number
          recebimento_item_id: string
          tenant_id: string
        }
        Update: {
          custo_unitario?: number
          devolucao_id?: string
          id?: string
          quantidade?: number
          recebimento_item_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "devolucao_compra_itens_devolucao_id_tenant_id_fkey"
            columns: ["devolucao_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "devolucoes_compra"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "devolucao_compra_itens_recebimento_item_id_tenant_id_fkey"
            columns: ["recebimento_item_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "recebimento_compra_itens"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      devolucoes_compra: {
        Row: {
          created_at: string
          credito_fornecedor: number
          criado_por: string
          data_devolucao: string
          estoque_local_id: string
          id: string
          motivo: string
          pedido_compra_id: string
          recebimento_id: string
          reducao_obrigacao: number
          tenant_id: string
          valor_total: number
        }
        Insert: {
          created_at?: string
          credito_fornecedor: number
          criado_por: string
          data_devolucao: string
          estoque_local_id: string
          id?: string
          motivo: string
          pedido_compra_id: string
          recebimento_id: string
          reducao_obrigacao: number
          tenant_id: string
          valor_total: number
        }
        Update: {
          created_at?: string
          credito_fornecedor?: number
          criado_por?: string
          data_devolucao?: string
          estoque_local_id?: string
          id?: string
          motivo?: string
          pedido_compra_id?: string
          recebimento_id?: string
          reducao_obrigacao?: number
          tenant_id?: string
          valor_total?: number
        }
        Relationships: [
          {
            foreignKeyName: "devolucoes_compra_estoque_local_id_tenant_id_fkey"
            columns: ["estoque_local_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "estoque_locais"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "devolucoes_compra_pedido_compra_id_tenant_id_fkey"
            columns: ["pedido_compra_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "pedidos_compra"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "devolucoes_compra_recebimento_id_tenant_id_fkey"
            columns: ["recebimento_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "recebimentos_compra"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      enderecos_clientes: {
        Row: {
          ativo: boolean
          bairro: string | null
          cep: string | null
          cidade: string | null
          cliente_id: string
          complemento: string | null
          created_at: string
          id: string
          instrucoes: string | null
          latitude: number | null
          logradouro: string | null
          longitude: number | null
          nome: string | null
          numero: string | null
          pais: string | null
          principal: boolean
          tenant_id: string
          tipo: string
          uf: string | null
          updated_at: string
        }
        Insert: {
          ativo?: boolean
          bairro?: string | null
          cep?: string | null
          cidade?: string | null
          cliente_id: string
          complemento?: string | null
          created_at?: string
          id?: string
          instrucoes?: string | null
          latitude?: number | null
          logradouro?: string | null
          longitude?: number | null
          nome?: string | null
          numero?: string | null
          pais?: string | null
          principal?: boolean
          tenant_id?: string
          tipo?: string
          uf?: string | null
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          bairro?: string | null
          cep?: string | null
          cidade?: string | null
          cliente_id?: string
          complemento?: string | null
          created_at?: string
          id?: string
          instrucoes?: string | null
          latitude?: number | null
          logradouro?: string | null
          longitude?: number | null
          nome?: string | null
          numero?: string | null
          pais?: string | null
          principal?: boolean
          tenant_id?: string
          tipo?: string
          uf?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_enderecos_clientes"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_9022e91a87d9b473548a"
            columns: ["cliente_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      entregas_pedido: {
        Row: {
          autorizada_com_saldo: boolean
          created_at: string
          criado_por: string
          documento_recebedor: string | null
          funcionario_id: string | null
          id: string
          idempotency_key: string
          motivo_autorizacao_saldo: string | null
          nome_recebedor: string
          observacoes: string | null
          ordem_servico_id: string
          request_fingerprint: string
          status: string
          tenant_id: string
        }
        Insert: {
          autorizada_com_saldo?: boolean
          created_at?: string
          criado_por: string
          documento_recebedor?: string | null
          funcionario_id?: string | null
          id?: string
          idempotency_key: string
          motivo_autorizacao_saldo?: string | null
          nome_recebedor: string
          observacoes?: string | null
          ordem_servico_id: string
          request_fingerprint: string
          status?: string
          tenant_id: string
        }
        Update: {
          autorizada_com_saldo?: boolean
          created_at?: string
          criado_por?: string
          documento_recebedor?: string | null
          funcionario_id?: string | null
          id?: string
          idempotency_key?: string
          motivo_autorizacao_saldo?: string | null
          nome_recebedor?: string
          observacoes?: string | null
          ordem_servico_id?: string
          request_fingerprint?: string
          status?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "entregas_pedido_funcionario_id_fkey"
            columns: ["funcionario_id"]
            isOneToOne: false
            referencedRelation: "funcionarios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entregas_pedido_ordem_servico_id_fkey"
            columns: ["ordem_servico_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entregas_pedido_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      entregas_pedido_itens: {
        Row: {
          created_at: string
          entrega_id: string
          id: string
          item_ordem_servico_id: string
          quantidade: number
          tenant_id: string
        }
        Insert: {
          created_at?: string
          entrega_id: string
          id?: string
          item_ordem_servico_id: string
          quantidade: number
          tenant_id: string
        }
        Update: {
          created_at?: string
          entrega_id?: string
          id?: string
          item_ordem_servico_id?: string
          quantidade?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "entregas_pedido_itens_entrega_id_fkey"
            columns: ["entrega_id"]
            isOneToOne: false
            referencedRelation: "entregas_pedido"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entregas_pedido_itens_item_ordem_servico_id_fkey"
            columns: ["item_ordem_servico_id"]
            isOneToOne: false
            referencedRelation: "itens_ordem_servico"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entregas_pedido_itens_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      estoque_locais: {
        Row: {
          ativo: boolean
          codigo: string
          created_at: string
          descricao: string | null
          id: string
          idempotency_key: string | null
          nome: string
          tenant_id: string
          updated_at: string
          versao: number
        }
        Insert: {
          ativo?: boolean
          codigo: string
          created_at?: string
          descricao?: string | null
          id?: string
          idempotency_key?: string | null
          nome: string
          tenant_id?: string
          updated_at?: string
          versao?: number
        }
        Update: {
          ativo?: boolean
          codigo?: string
          created_at?: string
          descricao?: string | null
          id?: string
          idempotency_key?: string | null
          nome?: string
          tenant_id?: string
          updated_at?: string
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "estoque_locais_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      estoque_produtos: {
        Row: {
          ativo: boolean
          categoria: string | null
          created_at: string
          fornecedor_id: string | null
          id: string
          localizacao: string | null
          nome: string
          preco_custo: number
          quantidade_atual: number
          quantidade_minima: number
          tenant_id: string
          unidade: string | null
          updated_at: string
        }
        Insert: {
          ativo?: boolean
          categoria?: string | null
          created_at?: string
          fornecedor_id?: string | null
          id?: string
          localizacao?: string | null
          nome: string
          preco_custo?: number
          quantidade_atual?: number
          quantidade_minima?: number
          tenant_id?: string
          unidade?: string | null
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          categoria?: string | null
          created_at?: string
          fornecedor_id?: string | null
          id?: string
          localizacao?: string | null
          nome?: string
          preco_custo?: number
          quantidade_atual?: number
          quantidade_minima?: number
          tenant_id?: string
          unidade?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "estoque_produtos_fornecedor_id_fkey"
            columns: ["fornecedor_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_b780e2e09f58bb29f4c4"
            columns: ["fornecedor_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      estoque_saldos: {
        Row: {
          estoque_local_id: string
          estoque_produto_id: string
          quantidade: number
          tenant_id: string
          updated_at: string
          versao: number
        }
        Insert: {
          estoque_local_id: string
          estoque_produto_id: string
          quantidade?: number
          tenant_id?: string
          updated_at?: string
          versao?: number
        }
        Update: {
          estoque_local_id?: string
          estoque_produto_id?: string
          quantidade?: number
          tenant_id?: string
          updated_at?: string
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "estoque_saldos_estoque_local_id_tenant_id_fkey"
            columns: ["estoque_local_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "estoque_locais"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "estoque_saldos_estoque_produto_id_tenant_id_fkey"
            columns: ["estoque_produto_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "estoque_produtos"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "estoque_saldos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      etiquetas_configuracoes: {
        Row: {
          altura_codigo_barras: number | null
          created_at: string
          id: string
          margem_lateral: number | null
          margem_superior: number | null
          modelo_impressora: string | null
          tamanho_etiqueta: string | null
          tamanho_fonte: number | null
          tenant_id: string
          tipo_impressora: string | null
          updated_at: string
        }
        Insert: {
          altura_codigo_barras?: number | null
          created_at?: string
          id?: string
          margem_lateral?: number | null
          margem_superior?: number | null
          modelo_impressora?: string | null
          tamanho_etiqueta?: string | null
          tamanho_fonte?: number | null
          tenant_id?: string
          tipo_impressora?: string | null
          updated_at?: string
        }
        Update: {
          altura_codigo_barras?: number | null
          created_at?: string
          id?: string
          margem_lateral?: number | null
          margem_superior?: number | null
          modelo_impressora?: string | null
          tamanho_etiqueta?: string | null
          tamanho_fonte?: number | null
          tenant_id?: string
          tipo_impressora?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      eventos_agenda: {
        Row: {
          concluido: boolean
          cor: string | null
          created_at: string
          data_evento: string
          descricao: string | null
          horario: string | null
          id: string
          tenant_id: string
          tipo: string
          titulo: string
          updated_at: string
        }
        Insert: {
          concluido?: boolean
          cor?: string | null
          created_at?: string
          data_evento: string
          descricao?: string | null
          horario?: string | null
          id?: string
          tenant_id?: string
          tipo?: string
          titulo: string
          updated_at?: string
        }
        Update: {
          concluido?: boolean
          cor?: string | null
          created_at?: string
          data_evento?: string
          descricao?: string | null
          horario?: string | null
          id?: string
          tenant_id?: string
          tipo?: string
          titulo?: string
          updated_at?: string
        }
        Relationships: []
      }
      fatura_pagamentos: {
        Row: {
          caixa_id: string
          caixa_movimentacao_id: string
          created_at: string
          criado_por: string
          data_pagamento: string
          fatura_id: string
          forma_pagamento: string
          id: string
          idempotency_key: string
          observacoes: string | null
          referencia: string | null
          request_fingerprint: string
          resultado: Json
          tenant_id: string
          valor: number
        }
        Insert: {
          caixa_id: string
          caixa_movimentacao_id: string
          created_at?: string
          criado_por: string
          data_pagamento: string
          fatura_id: string
          forma_pagamento: string
          id?: string
          idempotency_key: string
          observacoes?: string | null
          referencia?: string | null
          request_fingerprint: string
          resultado: Json
          tenant_id: string
          valor: number
        }
        Update: {
          caixa_id?: string
          caixa_movimentacao_id?: string
          created_at?: string
          criado_por?: string
          data_pagamento?: string
          fatura_id?: string
          forma_pagamento?: string
          id?: string
          idempotency_key?: string
          observacoes?: string | null
          referencia?: string | null
          request_fingerprint?: string
          resultado?: Json
          tenant_id?: string
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "fatura_pagamentos_caixa_tenant_fkey"
            columns: ["caixa_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "caixas"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "fatura_pagamentos_fatura_tenant_fkey"
            columns: ["fatura_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "faturas"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "fatura_pagamentos_movimento_tenant_fkey"
            columns: ["caixa_movimentacao_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "caixa_movimentacoes"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      faturas: {
        Row: {
          asaas_charge_id: string | null
          billing_idempotency_key: string | null
          boleto_linha_digitavel: string | null
          boleto_url: string | null
          canais_envio: string[] | null
          cancelado_em: string | null
          cancelado_por: string | null
          cancelamento_motivo: string | null
          categoria_id: string | null
          centro_custo_id: string | null
          chave_acesso: string | null
          cliente_id: string
          configuracao_fiscal_id: string | null
          created_at: string
          dados_transferencia: Json | null
          data_emissao_nf: string | null
          data_envio: string | null
          data_pagamento: string | null
          data_vencimento: string | null
          descricao_servico: string | null
          destinatario_envio: string | null
          erros_sefaz: Json | null
          fechamento_aprovado_em: string | null
          fechamento_aprovado_por: string | null
          forma_pagamento: string | null
          id: string
          imposto_calculado: Json | null
          itens_snapshot: Json | null
          link_pdf_nf: string | null
          mensagem_enviada: string | null
          natureza_operacao: string | null
          nfse_status: string
          numero_nf: string | null
          observacao_fatura: string | null
          operation_type: Database["public"]["Enums"]["operation_type"] | null
          periodo_fim: string
          periodo_inicio: string
          pix_copia_cola: string | null
          pix_qr_code: string | null
          protocolo_nfse: string | null
          relatorio_data: string | null
          relatorio_gerado: boolean | null
          snapshot_cliente: Json | null
          snapshot_emitente: Json | null
          status: string
          status_pagamento: string
          status_sefaz: string | null
          tenant_id: string
          tipo_relatorio: string | null
          unidade_id: string | null
          updated_at: string
          valor_pago: number
          valor_total: number
          vencimento_ajustado_por: string | null
          versao_financeira: number
          xml_nfse: string | null
        }
        Insert: {
          asaas_charge_id?: string | null
          billing_idempotency_key?: string | null
          boleto_linha_digitavel?: string | null
          boleto_url?: string | null
          canais_envio?: string[] | null
          cancelado_em?: string | null
          cancelado_por?: string | null
          cancelamento_motivo?: string | null
          categoria_id?: string | null
          centro_custo_id?: string | null
          chave_acesso?: string | null
          cliente_id: string
          configuracao_fiscal_id?: string | null
          created_at?: string
          dados_transferencia?: Json | null
          data_emissao_nf?: string | null
          data_envio?: string | null
          data_pagamento?: string | null
          data_vencimento?: string | null
          descricao_servico?: string | null
          destinatario_envio?: string | null
          erros_sefaz?: Json | null
          fechamento_aprovado_em?: string | null
          fechamento_aprovado_por?: string | null
          forma_pagamento?: string | null
          id?: string
          imposto_calculado?: Json | null
          itens_snapshot?: Json | null
          link_pdf_nf?: string | null
          mensagem_enviada?: string | null
          natureza_operacao?: string | null
          nfse_status?: string
          numero_nf?: string | null
          observacao_fatura?: string | null
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          periodo_fim: string
          periodo_inicio: string
          pix_copia_cola?: string | null
          pix_qr_code?: string | null
          protocolo_nfse?: string | null
          relatorio_data?: string | null
          relatorio_gerado?: boolean | null
          snapshot_cliente?: Json | null
          snapshot_emitente?: Json | null
          status?: string
          status_pagamento?: string
          status_sefaz?: string | null
          tenant_id?: string
          tipo_relatorio?: string | null
          unidade_id?: string | null
          updated_at?: string
          valor_pago?: number
          valor_total?: number
          vencimento_ajustado_por?: string | null
          versao_financeira?: number
          xml_nfse?: string | null
        }
        Update: {
          asaas_charge_id?: string | null
          billing_idempotency_key?: string | null
          boleto_linha_digitavel?: string | null
          boleto_url?: string | null
          canais_envio?: string[] | null
          cancelado_em?: string | null
          cancelado_por?: string | null
          cancelamento_motivo?: string | null
          categoria_id?: string | null
          centro_custo_id?: string | null
          chave_acesso?: string | null
          cliente_id?: string
          configuracao_fiscal_id?: string | null
          created_at?: string
          dados_transferencia?: Json | null
          data_emissao_nf?: string | null
          data_envio?: string | null
          data_pagamento?: string | null
          data_vencimento?: string | null
          descricao_servico?: string | null
          destinatario_envio?: string | null
          erros_sefaz?: Json | null
          fechamento_aprovado_em?: string | null
          fechamento_aprovado_por?: string | null
          forma_pagamento?: string | null
          id?: string
          imposto_calculado?: Json | null
          itens_snapshot?: Json | null
          link_pdf_nf?: string | null
          mensagem_enviada?: string | null
          natureza_operacao?: string | null
          nfse_status?: string
          numero_nf?: string | null
          observacao_fatura?: string | null
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          periodo_fim?: string
          periodo_inicio?: string
          pix_copia_cola?: string | null
          pix_qr_code?: string | null
          protocolo_nfse?: string | null
          relatorio_data?: string | null
          relatorio_gerado?: boolean | null
          snapshot_cliente?: Json | null
          snapshot_emitente?: Json | null
          status?: string
          status_pagamento?: string
          status_sefaz?: string | null
          tenant_id?: string
          tipo_relatorio?: string | null
          unidade_id?: string | null
          updated_at?: string
          valor_pago?: number
          valor_total?: number
          vencimento_ajustado_por?: string | null
          versao_financeira?: number
          xml_nfse?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "faturas_asaas_charge_id_fkey"
            columns: ["asaas_charge_id"]
            isOneToOne: false
            referencedRelation: "asaas_charges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "faturas_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias_financeiras"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "faturas_centro_custo_id_fkey"
            columns: ["centro_custo_id"]
            isOneToOne: false
            referencedRelation: "centros_custo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "faturas_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "faturas_configuracao_fiscal_tenant_fkey"
            columns: ["configuracao_fiscal_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "configuracoes_fiscais"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "faturas_unidade_id_fkey"
            columns: ["unidade_id"]
            isOneToOne: false
            referencedRelation: "unidades"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_2cc0fc28e082e7f7b741"
            columns: ["cliente_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_4e3e578eb6ddb1b95d4c"
            columns: ["asaas_charge_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "asaas_charges"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_a81d00a8034416f2cedc"
            columns: ["categoria_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "categorias_financeiras"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_af34efa0fe3b1a3be2e8"
            columns: ["centro_custo_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "centros_custo"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      fidelidade_configuracoes: {
        Row: {
          ativo: boolean
          ativo_domestico: boolean
          ativo_industrial: boolean
          created_at: string
          id: string
          pontos_minimos_resgate: number
          portal_exibir_fidelidade: boolean
          reais_por_ponto: number
          tenant_id: string
          updated_at: string
          valor_minimo_acumulo: number
          valor_por_ponto: number
        }
        Insert: {
          ativo?: boolean
          ativo_domestico?: boolean
          ativo_industrial?: boolean
          created_at?: string
          id?: string
          pontos_minimos_resgate?: number
          portal_exibir_fidelidade?: boolean
          reais_por_ponto?: number
          tenant_id: string
          updated_at?: string
          valor_minimo_acumulo?: number
          valor_por_ponto?: number
        }
        Update: {
          ativo?: boolean
          ativo_domestico?: boolean
          ativo_industrial?: boolean
          created_at?: string
          id?: string
          pontos_minimos_resgate?: number
          portal_exibir_fidelidade?: boolean
          reais_por_ponto?: number
          tenant_id?: string
          updated_at?: string
          valor_minimo_acumulo?: number
          valor_por_ponto?: number
        }
        Relationships: [
          {
            foreignKeyName: "fidelidade_configuracoes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      fidelidade_lancamentos: {
        Row: {
          cliente_id: string
          created_at: string
          criado_por: string | null
          descricao: string
          id: string
          idempotency_key: string
          ordem_servico_id: string | null
          pontos: number
          tenant_id: string
          tipo: string
          valor_referencia: number | null
        }
        Insert: {
          cliente_id: string
          created_at?: string
          criado_por?: string | null
          descricao: string
          id?: string
          idempotency_key: string
          ordem_servico_id?: string | null
          pontos: number
          tenant_id: string
          tipo: string
          valor_referencia?: number | null
        }
        Update: {
          cliente_id?: string
          created_at?: string
          criado_por?: string | null
          descricao?: string
          id?: string
          idempotency_key?: string
          ordem_servico_id?: string | null
          pontos?: number
          tenant_id?: string
          tipo?: string
          valor_referencia?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "fidelidade_lancamentos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fidelidade_lancamentos_ordem_servico_id_fkey"
            columns: ["ordem_servico_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fidelidade_lancamentos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      folha_beneficios: {
        Row: {
          ativo: boolean
          beneficio_id: string | null
          categoria: string | null
          created_at: string
          folha_id: string
          funcionario_id: string
          id: string
          nome: string
          observacao: string | null
          tenant_id: string
          tipo: string
          updated_at: string
          valor: number
          versao: number
        }
        Insert: {
          ativo?: boolean
          beneficio_id?: string | null
          categoria?: string | null
          created_at?: string
          folha_id: string
          funcionario_id: string
          id?: string
          nome: string
          observacao?: string | null
          tenant_id?: string
          tipo?: string
          updated_at?: string
          valor?: number
          versao?: number
        }
        Update: {
          ativo?: boolean
          beneficio_id?: string | null
          categoria?: string | null
          created_at?: string
          folha_id?: string
          funcionario_id?: string
          id?: string
          nome?: string
          observacao?: string | null
          tenant_id?: string
          tipo?: string
          updated_at?: string
          valor?: number
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "folha_beneficios_folha_id_fkey"
            columns: ["folha_id"]
            isOneToOne: false
            referencedRelation: "folha_pagamento"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_97dd5489872f3a187181"
            columns: ["folha_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "folha_pagamento"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "folha_beneficios_beneficio_id_tenant_fk"
            columns: ["beneficio_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "beneficios_catalogo"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "folha_beneficios_funcionario_id_tenant_fk"
            columns: ["funcionario_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "funcionarios"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      folha_pagamento: {
        Row: {
          adiantamento_salarial: number | null
          base_fgts: number | null
          base_irrf: number | null
          cancelado_em: string | null
          cancelado_por: string | null
          cancelamento_motivo: string | null
          comissoes: number
          competencia: string
          conta_pagar_id: string | null
          contribuicao_assistencial: number | null
          created_at: string
          custo_total_empresa: number
          data_pagamento: string | null
          desconto_cesta_basica: number | null
          desconto_emprestimo: number | null
          desconto_inss: number
          desconto_irrf: number
          desconto_vt: number
          dias_trabalhados: number | null
          estorno_provisao: number | null
          faixa_irrf: number | null
          funcionario_id: string
          gratificacao: number
          horas_extras: number
          horas_extras_100: number | null
          horas_extras_50: number | null
          horas_extras_70: number | null
          id: string
          liquido: number
          observacoes: string | null
          outros_beneficios: number
          outros_descontos: number
          plano_odontologico: number
          plano_saude: number
          reflexo_dsr: number | null
          salario_base: number
          salario_contrib_inss: number | null
          status: string
          tenant_id: string
          total_descontos: number
          total_proventos: number
          troco_mes: number | null
          troco_mes_anterior: number | null
          updated_at: string
          vale_alimentacao: number
          vale_refeicao: number
          vale_transporte: number
          valor_fgts: number | null
          versao: number
        }
        Insert: {
          adiantamento_salarial?: number | null
          base_fgts?: number | null
          base_irrf?: number | null
          cancelado_em?: string | null
          cancelado_por?: string | null
          cancelamento_motivo?: string | null
          comissoes?: number
          competencia: string
          conta_pagar_id?: string | null
          contribuicao_assistencial?: number | null
          created_at?: string
          custo_total_empresa?: number
          data_pagamento?: string | null
          desconto_cesta_basica?: number | null
          desconto_emprestimo?: number | null
          desconto_inss?: number
          desconto_irrf?: number
          desconto_vt?: number
          dias_trabalhados?: number | null
          estorno_provisao?: number | null
          faixa_irrf?: number | null
          funcionario_id: string
          gratificacao?: number
          horas_extras?: number
          horas_extras_100?: number | null
          horas_extras_50?: number | null
          horas_extras_70?: number | null
          id?: string
          liquido?: number
          observacoes?: string | null
          outros_beneficios?: number
          outros_descontos?: number
          plano_odontologico?: number
          plano_saude?: number
          reflexo_dsr?: number | null
          salario_base?: number
          salario_contrib_inss?: number | null
          status?: string
          tenant_id?: string
          total_descontos?: number
          total_proventos?: number
          troco_mes?: number | null
          troco_mes_anterior?: number | null
          updated_at?: string
          vale_alimentacao?: number
          vale_refeicao?: number
          vale_transporte?: number
          valor_fgts?: number | null
          versao?: number
        }
        Update: {
          adiantamento_salarial?: number | null
          base_fgts?: number | null
          base_irrf?: number | null
          cancelado_em?: string | null
          cancelado_por?: string | null
          cancelamento_motivo?: string | null
          comissoes?: number
          competencia?: string
          conta_pagar_id?: string | null
          contribuicao_assistencial?: number | null
          created_at?: string
          custo_total_empresa?: number
          data_pagamento?: string | null
          desconto_cesta_basica?: number | null
          desconto_emprestimo?: number | null
          desconto_inss?: number
          desconto_irrf?: number
          desconto_vt?: number
          dias_trabalhados?: number | null
          estorno_provisao?: number | null
          faixa_irrf?: number | null
          funcionario_id?: string
          gratificacao?: number
          horas_extras?: number
          horas_extras_100?: number | null
          horas_extras_50?: number | null
          horas_extras_70?: number | null
          id?: string
          liquido?: number
          observacoes?: string | null
          outros_beneficios?: number
          outros_descontos?: number
          plano_odontologico?: number
          plano_saude?: number
          reflexo_dsr?: number | null
          salario_base?: number
          salario_contrib_inss?: number | null
          status?: string
          tenant_id?: string
          total_descontos?: number
          total_proventos?: number
          troco_mes?: number | null
          troco_mes_anterior?: number | null
          updated_at?: string
          vale_alimentacao?: number
          vale_refeicao?: number
          vale_transporte?: number
          valor_fgts?: number | null
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "folha_pagamento_funcionario_id_fkey"
            columns: ["funcionario_id"]
            isOneToOne: false
            referencedRelation: "funcionarios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_5fd2795ee613cb861a0b"
            columns: ["funcionario_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "funcionarios"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "folha_pagamento_conta_pagar_id_tenant_fk"
            columns: ["conta_pagar_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "contas_pagar"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      folha_pagamento_historico: {
        Row: {
          created_at: string
          data_fechamento: string
          detalhes_beneficios: Json | null
          fechado_por: string | null
          funcionario_id: string
          id: string
          mes_referencia: string
          salario_base: number
          status_pagamento: string | null
          tenant_id: string
          total_beneficios: number
          total_descontos: number
          valor_liquido: number
        }
        Insert: {
          created_at?: string
          data_fechamento?: string
          detalhes_beneficios?: Json | null
          fechado_por?: string | null
          funcionario_id: string
          id?: string
          mes_referencia: string
          salario_base?: number
          status_pagamento?: string | null
          tenant_id?: string
          total_beneficios?: number
          total_descontos?: number
          valor_liquido?: number
        }
        Update: {
          created_at?: string
          data_fechamento?: string
          detalhes_beneficios?: Json | null
          fechado_por?: string | null
          funcionario_id?: string
          id?: string
          mes_referencia?: string
          salario_base?: number
          status_pagamento?: string | null
          tenant_id?: string
          total_beneficios?: number
          total_descontos?: number
          valor_liquido?: number
        }
        Relationships: [
          {
            foreignKeyName: "folha_pagamento_historico_funcionario_id_fkey"
            columns: ["funcionario_id"]
            isOneToOne: false
            referencedRelation: "funcionarios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_d4af4f64606b3e04ab98"
            columns: ["funcionario_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "funcionarios"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      folha_pagamento_operacoes: {
        Row: {
          competencia: string
          created_at: string
          criado_por: string
          dados: Json
          folha_id: string | null
          id: string
          idempotency_key: string
          request_hash: string
          resultado: Json
          tenant_id: string
          tipo: string
        }
        Insert: {
          competencia: string
          created_at?: string
          criado_por: string
          dados?: Json
          folha_id?: string | null
          id?: string
          idempotency_key: string
          request_hash: string
          resultado?: Json
          tenant_id: string
          tipo: string
        }
        Update: {
          competencia?: string
          created_at?: string
          criado_por?: string
          dados?: Json
          folha_id?: string | null
          id?: string
          idempotency_key?: string
          request_hash?: string
          resultado?: Json
          tenant_id?: string
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "folha_pagamento_operacoes_folha_tenant_fkey"
            columns: ["folha_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "folha_pagamento"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "folha_pagamento_operacoes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      fornecedores: {
        Row: {
          ativo: boolean
          categoria: string | null
          cnpj_cpf: string | null
          contato_nome: string | null
          created_at: string
          dia_vencimento: number | null
          email: string | null
          endereco: Json | null
          frequencia_pagamento: string | null
          id: string
          nome: string
          observacoes: string | null
          razao_social: string | null
          telefone: string | null
          tenant_id: string
          updated_at: string
          valor_recorrente: number | null
        }
        Insert: {
          ativo?: boolean
          categoria?: string | null
          cnpj_cpf?: string | null
          contato_nome?: string | null
          created_at?: string
          dia_vencimento?: number | null
          email?: string | null
          endereco?: Json | null
          frequencia_pagamento?: string | null
          id?: string
          nome: string
          observacoes?: string | null
          razao_social?: string | null
          telefone?: string | null
          tenant_id?: string
          updated_at?: string
          valor_recorrente?: number | null
        }
        Update: {
          ativo?: boolean
          categoria?: string | null
          cnpj_cpf?: string | null
          contato_nome?: string | null
          created_at?: string
          dia_vencimento?: number | null
          email?: string | null
          endereco?: Json | null
          frequencia_pagamento?: string | null
          id?: string
          nome?: string
          observacoes?: string | null
          razao_social?: string | null
          telefone?: string | null
          tenant_id?: string
          updated_at?: string
          valor_recorrente?: number | null
        }
        Relationships: []
      }
      funcionarios: {
        Row: {
          access_mode: string | null
          ativo: boolean
          avatar_url: string | null
          banco_agencia: string | null
          banco_conta: string | null
          banco_nome: string | null
          banco_tipo_conta: string | null
          carga_horaria: number | null
          cargo: string
          cbo: string | null
          centro_custo: string | null
          cnh_categoria: string | null
          cnh_numero: string | null
          cnh_validade: string | null
          codigo_externo: string | null
          comissao_percentual: number | null
          contato_emergencia_nome: string | null
          contato_emergencia_parentesco: string | null
          contato_emergencia_telefone: string | null
          cpf: string | null
          created_at: string
          ctps_numero: string | null
          ctps_serie: string | null
          ctps_uf: string | null
          data_admissao: string | null
          data_demissao: string | null
          data_nascimento: string | null
          default_route: string | null
          departamento: string | null
          desconto_inss_percentual: number | null
          desconto_vt_percentual: number | null
          dias_trabalhados: string[] | null
          email: string | null
          empregador_cnpj: string | null
          empregador_nome: string | null
          endereco: Json | null
          escolaridade: string | null
          estado_civil: string | null
          filial: string | null
          genero: string | null
          gratificacao: number | null
          id: string
          insalubridade_percentual: number | null
          login: string
          matricula_inss: string | null
          nacionalidade: string | null
          naturalidade: string | null
          nome: string
          nome_mae: string | null
          nome_pai: string | null
          observacoes: string | null
          outros_beneficios: number | null
          outros_descontos: number | null
          periculosidade: boolean | null
          pis: string | null
          pix_chave: string | null
          pix_tipo_chave: string | null
          plano_odontologico: number | null
          plano_saude: number | null
          regime_jornada: string | null
          rg: string | null
          rg_orgao_emissor: string | null
          salario_base: number | null
          telefone: string | null
          tenant_id: string
          tipo_contrato: string | null
          titulo_eleitor: string | null
          unidade_ativa_id: string | null
          updated_at: string
          user_id: string | null
          vale_alimentacao: number | null
          vale_refeicao: number | null
          vale_transporte: number | null
          valor_hora: number | null
        }
        Insert: {
          access_mode?: string | null
          ativo?: boolean
          avatar_url?: string | null
          banco_agencia?: string | null
          banco_conta?: string | null
          banco_nome?: string | null
          banco_tipo_conta?: string | null
          carga_horaria?: number | null
          cargo: string
          cbo?: string | null
          centro_custo?: string | null
          cnh_categoria?: string | null
          cnh_numero?: string | null
          cnh_validade?: string | null
          codigo_externo?: string | null
          comissao_percentual?: number | null
          contato_emergencia_nome?: string | null
          contato_emergencia_parentesco?: string | null
          contato_emergencia_telefone?: string | null
          cpf?: string | null
          created_at?: string
          ctps_numero?: string | null
          ctps_serie?: string | null
          ctps_uf?: string | null
          data_admissao?: string | null
          data_demissao?: string | null
          data_nascimento?: string | null
          default_route?: string | null
          departamento?: string | null
          desconto_inss_percentual?: number | null
          desconto_vt_percentual?: number | null
          dias_trabalhados?: string[] | null
          email?: string | null
          empregador_cnpj?: string | null
          empregador_nome?: string | null
          endereco?: Json | null
          escolaridade?: string | null
          estado_civil?: string | null
          filial?: string | null
          genero?: string | null
          gratificacao?: number | null
          id?: string
          insalubridade_percentual?: number | null
          login: string
          matricula_inss?: string | null
          nacionalidade?: string | null
          naturalidade?: string | null
          nome: string
          nome_mae?: string | null
          nome_pai?: string | null
          observacoes?: string | null
          outros_beneficios?: number | null
          outros_descontos?: number | null
          periculosidade?: boolean | null
          pis?: string | null
          pix_chave?: string | null
          pix_tipo_chave?: string | null
          plano_odontologico?: number | null
          plano_saude?: number | null
          regime_jornada?: string | null
          rg?: string | null
          rg_orgao_emissor?: string | null
          salario_base?: number | null
          telefone?: string | null
          tenant_id?: string
          tipo_contrato?: string | null
          titulo_eleitor?: string | null
          unidade_ativa_id?: string | null
          updated_at?: string
          user_id?: string | null
          vale_alimentacao?: number | null
          vale_refeicao?: number | null
          vale_transporte?: number | null
          valor_hora?: number | null
        }
        Update: {
          access_mode?: string | null
          ativo?: boolean
          avatar_url?: string | null
          banco_agencia?: string | null
          banco_conta?: string | null
          banco_nome?: string | null
          banco_tipo_conta?: string | null
          carga_horaria?: number | null
          cargo?: string
          cbo?: string | null
          centro_custo?: string | null
          cnh_categoria?: string | null
          cnh_numero?: string | null
          cnh_validade?: string | null
          codigo_externo?: string | null
          comissao_percentual?: number | null
          contato_emergencia_nome?: string | null
          contato_emergencia_parentesco?: string | null
          contato_emergencia_telefone?: string | null
          cpf?: string | null
          created_at?: string
          ctps_numero?: string | null
          ctps_serie?: string | null
          ctps_uf?: string | null
          data_admissao?: string | null
          data_demissao?: string | null
          data_nascimento?: string | null
          default_route?: string | null
          departamento?: string | null
          desconto_inss_percentual?: number | null
          desconto_vt_percentual?: number | null
          dias_trabalhados?: string[] | null
          email?: string | null
          empregador_cnpj?: string | null
          empregador_nome?: string | null
          endereco?: Json | null
          escolaridade?: string | null
          estado_civil?: string | null
          filial?: string | null
          genero?: string | null
          gratificacao?: number | null
          id?: string
          insalubridade_percentual?: number | null
          login?: string
          matricula_inss?: string | null
          nacionalidade?: string | null
          naturalidade?: string | null
          nome?: string
          nome_mae?: string | null
          nome_pai?: string | null
          observacoes?: string | null
          outros_beneficios?: number | null
          outros_descontos?: number | null
          periculosidade?: boolean | null
          pis?: string | null
          pix_chave?: string | null
          pix_tipo_chave?: string | null
          plano_odontologico?: number | null
          plano_saude?: number | null
          regime_jornada?: string | null
          rg?: string | null
          rg_orgao_emissor?: string | null
          salario_base?: number | null
          telefone?: string | null
          tenant_id?: string
          tipo_contrato?: string | null
          titulo_eleitor?: string | null
          unidade_ativa_id?: string | null
          updated_at?: string
          user_id?: string | null
          vale_alimentacao?: number | null
          vale_refeicao?: number | null
          vale_transporte?: number | null
          valor_hora?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "funcionarios_unidade_ativa_id_fkey"
            columns: ["unidade_ativa_id"]
            isOneToOne: false
            referencedRelation: "unidades"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "funcionarios_unidade_ativa_tenant_fkey"
            columns: ["unidade_ativa_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "unidades"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      historico_envios: {
        Row: {
          canal: string
          created_at: string
          destinatario: string
          documentos_enviados: string[] | null
          erro_mensagem: string | null
          fatura_id: string
          id: string
          mensagem: string | null
          status: string
          tenant_id: string
          usuario: string | null
        }
        Insert: {
          canal: string
          created_at?: string
          destinatario: string
          documentos_enviados?: string[] | null
          erro_mensagem?: string | null
          fatura_id: string
          id?: string
          mensagem?: string | null
          status?: string
          tenant_id?: string
          usuario?: string | null
        }
        Update: {
          canal?: string
          created_at?: string
          destinatario?: string
          documentos_enviados?: string[] | null
          erro_mensagem?: string | null
          fatura_id?: string
          id?: string
          mensagem?: string | null
          status?: string
          tenant_id?: string
          usuario?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "historico_envios_fatura_id_fkey"
            columns: ["fatura_id"]
            isOneToOne: false
            referencedRelation: "faturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_175fee28d6868ffa1acf"
            columns: ["fatura_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "faturas"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      historico_producao: {
        Row: {
          created_at: string
          dados_formulario: Json | null
          etapa_anterior: string | null
          etapa_nova: string
          funcionario_id: string | null
          id: string
          observacoes: string | null
          ordem_servico_id: string
          tempo_na_etapa_anterior: string | null
          tenant_id: string
        }
        Insert: {
          created_at?: string
          dados_formulario?: Json | null
          etapa_anterior?: string | null
          etapa_nova: string
          funcionario_id?: string | null
          id?: string
          observacoes?: string | null
          ordem_servico_id: string
          tempo_na_etapa_anterior?: string | null
          tenant_id?: string
        }
        Update: {
          created_at?: string
          dados_formulario?: Json | null
          etapa_anterior?: string | null
          etapa_nova?: string
          funcionario_id?: string | null
          id?: string
          observacoes?: string | null
          ordem_servico_id?: string
          tempo_na_etapa_anterior?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "historico_producao_funcionario_id_fkey"
            columns: ["funcionario_id"]
            isOneToOne: false
            referencedRelation: "funcionarios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "historico_producao_ordem_servico_id_fkey"
            columns: ["ordem_servico_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_394c106d1ce47ea9288c"
            columns: ["ordem_servico_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_90db813f10752f43393e"
            columns: ["funcionario_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "funcionarios"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      itens_contrato_aluguel: {
        Row: {
          contrato_id: string
          created_at: string
          descricao_item: string | null
          id: string
          produto_id: string | null
          quantidade: number
          tenant_id: string
          unidade: string | null
          updated_at: string
          valor_unitario: number
        }
        Insert: {
          contrato_id: string
          created_at?: string
          descricao_item?: string | null
          id?: string
          produto_id?: string | null
          quantidade?: number
          tenant_id?: string
          unidade?: string | null
          updated_at?: string
          valor_unitario?: number
        }
        Update: {
          contrato_id?: string
          created_at?: string
          descricao_item?: string | null
          id?: string
          produto_id?: string | null
          quantidade?: number
          tenant_id?: string
          unidade?: string | null
          updated_at?: string
          valor_unitario?: number
        }
        Relationships: [
          {
            foreignKeyName: "itens_contrato_aluguel_contrato_id_fkey"
            columns: ["contrato_id"]
            isOneToOne: false
            referencedRelation: "contratos_aluguel"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "itens_contrato_aluguel_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_9704b648f58aa3b4080b"
            columns: ["produto_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_a3ec06db8d4d71eecc5c"
            columns: ["contrato_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "contratos_aluguel"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      itens_lancamento: {
        Row: {
          created_at: string
          id: string
          lancamento_id: string
          preco_unitario: number
          produto_nome: string
          quantidade: number
          subtotal: number
          tenant_id: string
          unidade: string
        }
        Insert: {
          created_at?: string
          id?: string
          lancamento_id: string
          preco_unitario: number
          produto_nome: string
          quantidade: number
          subtotal: number
          tenant_id?: string
          unidade?: string
        }
        Update: {
          created_at?: string
          id?: string
          lancamento_id?: string
          preco_unitario?: number
          produto_nome?: string
          quantidade?: number
          subtotal?: number
          tenant_id?: string
          unidade?: string
        }
        Relationships: [
          {
            foreignKeyName: "itens_lancamento_lancamento_id_fkey"
            columns: ["lancamento_id"]
            isOneToOne: false
            referencedRelation: "lancamentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_0bb55961405d3a04213d"
            columns: ["lancamento_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "lancamentos"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      itens_lancamento_cliente: {
        Row: {
          created_at: string | null
          id: string
          lancamento_id: string
          observacoes: string | null
          produto_id: string
          quantidade: number
          tenant_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          lancamento_id: string
          observacoes?: string | null
          produto_id: string
          quantidade: number
          tenant_id?: string
        }
        Update: {
          created_at?: string | null
          id?: string
          lancamento_id?: string
          observacoes?: string | null
          produto_id?: string
          quantidade?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_itens_lancamento_cliente_produto"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "itens_lancamento_cliente_lancamento_id_fkey"
            columns: ["lancamento_id"]
            isOneToOne: false
            referencedRelation: "lancamentos_cliente"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_4e22dbf726653669eabf"
            columns: ["produto_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_b125cf4b4f35d57544f7"
            columns: ["lancamento_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "lancamentos_cliente"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      itens_ordem_servico: {
        Row: {
          avarias: string | null
          cor_item: string | null
          created_at: string
          id: string
          marca_item: string | null
          observacoes: string | null
          operation_type: Database["public"]["Enums"]["operation_type"] | null
          ordem_servico_id: string
          posicao_prateleira: string | null
          preco_unitario: number
          produto_id: string
          quantidade: number
          quantidade_aprovada: number
          quantidade_entregue: number
          quantidade_retida: number
          quantidade_retrabalho: number
          subtotal: number
          tenant_id: string
          unidade_id: string | null
        }
        Insert: {
          avarias?: string | null
          cor_item?: string | null
          created_at?: string
          id?: string
          marca_item?: string | null
          observacoes?: string | null
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          ordem_servico_id: string
          posicao_prateleira?: string | null
          preco_unitario: number
          produto_id: string
          quantidade?: number
          quantidade_aprovada?: number
          quantidade_entregue?: number
          quantidade_retida?: number
          quantidade_retrabalho?: number
          subtotal: number
          tenant_id?: string
          unidade_id?: string | null
        }
        Update: {
          avarias?: string | null
          cor_item?: string | null
          created_at?: string
          id?: string
          marca_item?: string | null
          observacoes?: string | null
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          ordem_servico_id?: string
          posicao_prateleira?: string | null
          preco_unitario?: number
          produto_id?: string
          quantidade?: number
          quantidade_aprovada?: number
          quantidade_entregue?: number
          quantidade_retida?: number
          quantidade_retrabalho?: number
          subtotal?: number
          tenant_id?: string
          unidade_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "itens_ordem_servico_ordem_servico_id_fkey"
            columns: ["ordem_servico_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "itens_ordem_servico_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "itens_ordem_servico_unidade_id_fkey"
            columns: ["unidade_id"]
            isOneToOne: false
            referencedRelation: "unidades"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_6d244e33cca3a4644279"
            columns: ["produto_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_f8f4dd073af7bcbca3f5"
            columns: ["ordem_servico_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      lancamentos: {
        Row: {
          cliente_id: string
          created_at: string
          data_entrega: string | null
          data_lancamento: string
          etapa: string
          fatura_id: string | null
          id: string
          numero_rol: string | null
          observacao: string | null
          operation_type: Database["public"]["Enums"]["operation_type"] | null
          ordem_servico_id: string | null
          status: string
          tenant_id: string
          unidade_id: string | null
          updated_at: string
          valor_total: number
        }
        Insert: {
          cliente_id: string
          created_at?: string
          data_entrega?: string | null
          data_lancamento?: string
          etapa?: string
          fatura_id?: string | null
          id?: string
          numero_rol?: string | null
          observacao?: string | null
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          ordem_servico_id?: string | null
          status?: string
          tenant_id?: string
          unidade_id?: string | null
          updated_at?: string
          valor_total?: number
        }
        Update: {
          cliente_id?: string
          created_at?: string
          data_entrega?: string | null
          data_lancamento?: string
          etapa?: string
          fatura_id?: string | null
          id?: string
          numero_rol?: string | null
          observacao?: string | null
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          ordem_servico_id?: string | null
          status?: string
          tenant_id?: string
          unidade_id?: string | null
          updated_at?: string
          valor_total?: number
        }
        Relationships: [
          {
            foreignKeyName: "lancamentos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamentos_fatura_id_fkey"
            columns: ["fatura_id"]
            isOneToOne: false
            referencedRelation: "faturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamentos_ordem_servico_id_fkey"
            columns: ["ordem_servico_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamentos_unidade_id_fkey"
            columns: ["unidade_id"]
            isOneToOne: false
            referencedRelation: "unidades"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_6a87b4aec2bdd5ee5ed1"
            columns: ["cliente_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_f2572d70b21b8fec581c"
            columns: ["fatura_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "faturas"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      lancamentos_cliente: {
        Row: {
          cliente_id: string
          created_at: string | null
          data_lancamento: string | null
          id: string
          observacoes: string | null
          operation_type: Database["public"]["Enums"]["operation_type"] | null
          ordem_servico_id: string | null
          portal_idempotency_key: string | null
          status: string | null
          tenant_id: string
          unidade_id: string | null
          updated_at: string | null
        }
        Insert: {
          cliente_id: string
          created_at?: string | null
          data_lancamento?: string | null
          id?: string
          observacoes?: string | null
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          ordem_servico_id?: string | null
          portal_idempotency_key?: string | null
          status?: string | null
          tenant_id?: string
          unidade_id?: string | null
          updated_at?: string | null
        }
        Update: {
          cliente_id?: string
          created_at?: string | null
          data_lancamento?: string | null
          id?: string
          observacoes?: string | null
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          ordem_servico_id?: string | null
          portal_idempotency_key?: string | null
          status?: string | null
          tenant_id?: string
          unidade_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_lancamentos_cliente_cliente"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_lancamentos_cliente_os"
            columns: ["ordem_servico_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamentos_cliente_unidade_id_fkey"
            columns: ["unidade_id"]
            isOneToOne: false
            referencedRelation: "unidades"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_298d7fad913c92fead22"
            columns: ["ordem_servico_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_2b6e8d32dd6416219fec"
            columns: ["cliente_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      lancamentos_fatura: {
        Row: {
          created_at: string
          fatura_id: string
          id: string
          lancamento_id: string
          tenant_id: string
        }
        Insert: {
          created_at?: string
          fatura_id: string
          id?: string
          lancamento_id: string
          tenant_id?: string
        }
        Update: {
          created_at?: string
          fatura_id?: string
          id?: string
          lancamento_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lancamentos_fatura_fatura_id_fkey"
            columns: ["fatura_id"]
            isOneToOne: false
            referencedRelation: "faturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamentos_fatura_lancamento_id_fkey"
            columns: ["lancamento_id"]
            isOneToOne: false
            referencedRelation: "lancamentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_a02123616a255166731b"
            columns: ["lancamento_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "lancamentos"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_bab2b8d8ac505e7dad9e"
            columns: ["fatura_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "faturas"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      lotes_ordens: {
        Row: {
          created_at: string
          id: string
          lote_id: string
          ordem_servico_id: string
          tenant_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          lote_id: string
          ordem_servico_id: string
          tenant_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          lote_id?: string
          ordem_servico_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lotes_ordens_lote_id_fkey"
            columns: ["lote_id"]
            isOneToOne: false
            referencedRelation: "lotes_producao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lotes_ordens_ordem_servico_id_fkey"
            columns: ["ordem_servico_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_a65eecd93baecb6e7bd5"
            columns: ["lote_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "lotes_producao"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_cac8e936077c3762d227"
            columns: ["ordem_servico_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      lotes_producao: {
        Row: {
          created_at: string
          etapa_atual: string | null
          id: string
          numero_lote: string
          observacoes: string | null
          status: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          etapa_atual?: string | null
          id?: string
          numero_lote: string
          observacoes?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          etapa_atual?: string | null
          id?: string
          numero_lote?: string
          observacoes?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      mensagens_log: {
        Row: {
          attempt_count: number
          canal: string
          cliente_id: string | null
          created_at: string
          delivered_at: string | null
          erro: string | null
          evento: string
          fatura_id: string | null
          id: string
          idempotency_key: string | null
          last_error_code: string | null
          manual_parent_id: string | null
          media_kind: string | null
          media_mime_type: string | null
          media_storage_path: string | null
          mensagem: string
          ordem_servico_id: string | null
          provider_attempted_at: string | null
          provider_message_id: string | null
          read_at: string | null
          reconciled_at: string | null
          reconciliation_reason: string | null
          reconciliation_result: string | null
          requested_by: string | null
          sent_at: string | null
          status: string
          telefone: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          attempt_count?: number
          canal?: string
          cliente_id?: string | null
          created_at?: string
          delivered_at?: string | null
          erro?: string | null
          evento: string
          fatura_id?: string | null
          id?: string
          idempotency_key?: string | null
          last_error_code?: string | null
          manual_parent_id?: string | null
          media_kind?: string | null
          media_mime_type?: string | null
          media_storage_path?: string | null
          mensagem: string
          ordem_servico_id?: string | null
          provider_attempted_at?: string | null
          provider_message_id?: string | null
          read_at?: string | null
          reconciled_at?: string | null
          reconciliation_reason?: string | null
          reconciliation_result?: string | null
          requested_by?: string | null
          sent_at?: string | null
          status?: string
          telefone: string
          tenant_id?: string
          updated_at?: string
        }
        Update: {
          attempt_count?: number
          canal?: string
          cliente_id?: string | null
          created_at?: string
          delivered_at?: string | null
          erro?: string | null
          evento?: string
          fatura_id?: string | null
          id?: string
          idempotency_key?: string | null
          last_error_code?: string | null
          manual_parent_id?: string | null
          media_kind?: string | null
          media_mime_type?: string | null
          media_storage_path?: string | null
          mensagem?: string
          ordem_servico_id?: string | null
          provider_attempted_at?: string | null
          provider_message_id?: string | null
          read_at?: string | null
          reconciled_at?: string | null
          reconciliation_reason?: string | null
          reconciliation_result?: string | null
          requested_by?: string | null
          sent_at?: string | null
          status?: string
          telefone?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mensagens_log_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mensagens_log_ordem_servico_id_fkey"
            columns: ["ordem_servico_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_4db74239615c6b47686e"
            columns: ["cliente_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_db299b6e22e82201e9c4"
            columns: ["ordem_servico_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "mensagens_log_fatura_id_tenant_fk"
            columns: ["fatura_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "faturas"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "mensagens_log_manual_parent_id_tenant_fk"
            columns: ["manual_parent_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "mensagens_log"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      mensagens_log_eventos: {
        Row: {
          ator_id: string | null
          id: string
          mensagem_id: string
          motivo: string | null
          ocorrido_em: string
          status_anterior: string | null
          status_novo: string
          tenant_id: string
        }
        Insert: {
          ator_id?: string | null
          id?: string
          mensagem_id: string
          motivo?: string | null
          ocorrido_em?: string
          status_anterior?: string | null
          status_novo: string
          tenant_id: string
        }
        Update: {
          ator_id?: string | null
          id?: string
          mensagem_id?: string
          motivo?: string | null
          ocorrido_em?: string
          status_anterior?: string | null
          status_novo?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mensagens_log_eventos_mensagem_id_fkey"
            columns: ["mensagem_id"]
            isOneToOne: false
            referencedRelation: "mensagens_log"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mensagens_log_eventos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      modulo_permissoes: {
        Row: {
          created_at: string
          funcionario_id: string
          id: string
          modulo_key: string
          tem_acesso: boolean
          tenant_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          funcionario_id: string
          id?: string
          modulo_key: string
          tem_acesso?: boolean
          tenant_id?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          funcionario_id?: string
          id?: string
          modulo_key?: string
          tem_acesso?: boolean
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "modulo_permissoes_funcionario_id_fkey"
            columns: ["funcionario_id"]
            isOneToOne: false
            referencedRelation: "funcionarios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_263c66e3cec419672a8a"
            columns: ["funcionario_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "funcionarios"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      motoristas: {
        Row: {
          ativo: boolean
          cnh: string | null
          cnh_validade: string | null
          created_at: string
          email: string | null
          funcionario_id: string | null
          id: string
          nome: string
          telefone: string | null
          tenant_id: string
          updated_at: string
        }
        Insert: {
          ativo?: boolean
          cnh?: string | null
          cnh_validade?: string | null
          created_at?: string
          email?: string | null
          funcionario_id?: string | null
          id?: string
          nome: string
          telefone?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          cnh?: string | null
          cnh_validade?: string | null
          created_at?: string
          email?: string | null
          funcionario_id?: string | null
          id?: string
          nome?: string
          telefone?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "motoristas_funcionario_id_fkey"
            columns: ["funcionario_id"]
            isOneToOne: false
            referencedRelation: "funcionarios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_e29bb6169f782efdef4e"
            columns: ["funcionario_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "funcionarios"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      movimentacoes_estoque: {
        Row: {
          created_at: string
          criado_por: string | null
          custo_unitario: number | null
          estoque_local_id: string | null
          estoque_produto_id: string
          fornecedor_id: string | null
          funcionario_id: string | null
          id: string
          idempotency_key: string | null
          local_destino_id: string | null
          local_origem_id: string | null
          motivo: string | null
          natureza: string
          quantidade: number
          saldo_local_anterior: number | null
          saldo_local_posterior: number | null
          tenant_id: string
          tipo: string
        }
        Insert: {
          created_at?: string
          criado_por?: string | null
          custo_unitario?: number | null
          estoque_local_id?: string | null
          estoque_produto_id: string
          fornecedor_id?: string | null
          funcionario_id?: string | null
          id?: string
          idempotency_key?: string | null
          local_destino_id?: string | null
          local_origem_id?: string | null
          motivo?: string | null
          natureza?: string
          quantidade: number
          saldo_local_anterior?: number | null
          saldo_local_posterior?: number | null
          tenant_id?: string
          tipo?: string
        }
        Update: {
          created_at?: string
          criado_por?: string | null
          custo_unitario?: number | null
          estoque_local_id?: string | null
          estoque_produto_id?: string
          fornecedor_id?: string | null
          funcionario_id?: string | null
          id?: string
          idempotency_key?: string | null
          local_destino_id?: string | null
          local_origem_id?: string | null
          motivo?: string | null
          natureza?: string
          quantidade?: number
          saldo_local_anterior?: number | null
          saldo_local_posterior?: number | null
          tenant_id?: string
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "movimentacoes_estoque_estoque_produto_id_fkey"
            columns: ["estoque_produto_id"]
            isOneToOne: false
            referencedRelation: "estoque_produtos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimentacoes_estoque_fornecedor_id_fkey"
            columns: ["fornecedor_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimentacoes_estoque_funcionario_id_fkey"
            columns: ["funcionario_id"]
            isOneToOne: false
            referencedRelation: "funcionarios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimentacoes_estoque_local_tenant_fk"
            columns: ["estoque_local_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "estoque_locais"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_18af6d76672913edcef5"
            columns: ["fornecedor_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_43376c60a7344d33f777"
            columns: ["estoque_produto_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "estoque_produtos"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_65a3a9d5c2f32144c4ef"
            columns: ["funcionario_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "funcionarios"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "movimentacoes_estoque_local_destino_id_tenant_fk"
            columns: ["local_destino_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "estoque_locais"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "movimentacoes_estoque_local_origem_id_tenant_fk"
            columns: ["local_origem_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "estoque_locais"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      nfse_documentos: {
        Row: {
          ambiente: string
          atualizado_por: string | null
          autorizado_em: string | null
          cancelado_em: string | null
          cancelamento_motivo: string | null
          chave_acesso: string | null
          configuracao_fiscal_id: string
          created_at: string
          criado_por: string | null
          danfse_storage_path: string | null
          erros: Json
          fatura_id: string
          id: string
          idempotency_key: string
          numero: string | null
          payload_resumo: Json
          protocolo: string | null
          provedor: string
          request_fingerprint: string
          solicitado_em: string | null
          status: string
          tenant_id: string
          tentativas: number
          updated_at: string
          xml_storage_path: string | null
        }
        Insert: {
          ambiente: string
          atualizado_por?: string | null
          autorizado_em?: string | null
          cancelado_em?: string | null
          cancelamento_motivo?: string | null
          chave_acesso?: string | null
          configuracao_fiscal_id: string
          created_at?: string
          criado_por?: string | null
          danfse_storage_path?: string | null
          erros?: Json
          fatura_id: string
          id?: string
          idempotency_key: string
          numero?: string | null
          payload_resumo?: Json
          protocolo?: string | null
          provedor?: string
          request_fingerprint: string
          solicitado_em?: string | null
          status?: string
          tenant_id: string
          tentativas?: number
          updated_at?: string
          xml_storage_path?: string | null
        }
        Update: {
          ambiente?: string
          atualizado_por?: string | null
          autorizado_em?: string | null
          cancelado_em?: string | null
          cancelamento_motivo?: string | null
          chave_acesso?: string | null
          configuracao_fiscal_id?: string
          created_at?: string
          criado_por?: string | null
          danfse_storage_path?: string | null
          erros?: Json
          fatura_id?: string
          id?: string
          idempotency_key?: string
          numero?: string | null
          payload_resumo?: Json
          protocolo?: string | null
          provedor?: string
          request_fingerprint?: string
          solicitado_em?: string | null
          status?: string
          tenant_id?: string
          tentativas?: number
          updated_at?: string
          xml_storage_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nfse_documentos_config_tenant_fkey"
            columns: ["configuracao_fiscal_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "configuracoes_fiscais"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "nfse_documentos_fatura_tenant_fkey"
            columns: ["fatura_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "faturas"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      notificacoes_config: {
        Row: {
          ativo: boolean | null
          canal: string
          created_at: string | null
          evento: string
          id: string
          template: string
          tenant_id: string
          updated_at: string | null
          variaveis: Json | null
        }
        Insert: {
          ativo?: boolean | null
          canal: string
          created_at?: string | null
          evento: string
          id?: string
          template: string
          tenant_id?: string
          updated_at?: string | null
          variaveis?: Json | null
        }
        Update: {
          ativo?: boolean | null
          canal?: string
          created_at?: string | null
          evento?: string
          id?: string
          template?: string
          tenant_id?: string
          updated_at?: string | null
          variaveis?: Json | null
        }
        Relationships: []
      }
      notificacoes_enviadas: {
        Row: {
          cliente_id: string | null
          enviado_em: string
          evento: string
          id: string
          ordem_servico_id: string
          tenant_id: string
        }
        Insert: {
          cliente_id?: string | null
          enviado_em?: string
          evento: string
          id?: string
          ordem_servico_id: string
          tenant_id?: string
        }
        Update: {
          cliente_id?: string | null
          enviado_em?: string
          evento?: string
          id?: string
          ordem_servico_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notificacoes_enviadas_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notificacoes_enviadas_ordem_servico_id_fkey"
            columns: ["ordem_servico_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_cd54098296429d134c1a"
            columns: ["cliente_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_f7a43746f8853a02166c"
            columns: ["ordem_servico_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      operacao_migracao_ambiguidades: {
        Row: {
          created_at: string
          id: string
          reason: string
          resolved_at: string | null
          resolved_by: string | null
          source_column: string
          source_id: string
          source_table: string
          source_value: string | null
          suggested_operation:
            | Database["public"]["Enums"]["operation_type"]
            | null
          tenant_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          reason: string
          resolved_at?: string | null
          resolved_by?: string | null
          source_column: string
          source_id: string
          source_table: string
          source_value?: string | null
          suggested_operation?:
            | Database["public"]["Enums"]["operation_type"]
            | null
          tenant_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          reason?: string
          resolved_at?: string | null
          resolved_by?: string | null
          source_column?: string
          source_id?: string
          source_table?: string
          source_value?: string | null
          suggested_operation?:
            | Database["public"]["Enums"]["operation_type"]
            | null
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "operacao_migracao_ambiguidades_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      orcamentos: {
        Row: {
          area_operacao: string | null
          cliente_id: string
          codigo: string | null
          created_at: string
          criado_por: string | null
          id: string
          itens_snapshot: Json
          observacoes: string | null
          status: string
          tenant_id: string
          updated_at: string
          validade: string | null
          valor_total: number
        }
        Insert: {
          area_operacao?: string | null
          cliente_id: string
          codigo?: string | null
          created_at?: string
          criado_por?: string | null
          id?: string
          itens_snapshot?: Json
          observacoes?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
          validade?: string | null
          valor_total?: number
        }
        Update: {
          area_operacao?: string | null
          cliente_id?: string
          codigo?: string | null
          created_at?: string
          criado_por?: string | null
          id?: string
          itens_snapshot?: Json
          observacoes?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
          validade?: string | null
          valor_total?: number
        }
        Relationships: [
          {
            foreignKeyName: "orcamentos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_a8286304b74906102eae"
            columns: ["cliente_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      ordem_anexos: {
        Row: {
          categoria: string
          content_type: string
          created_at: string
          criado_por: string
          descricao: string | null
          id: string
          nome_arquivo: string
          object_path: string
          ordem_servico_id: string
          size_bytes: number
          tenant_id: string
        }
        Insert: {
          categoria: string
          content_type: string
          created_at?: string
          criado_por: string
          descricao?: string | null
          id?: string
          nome_arquivo: string
          object_path: string
          ordem_servico_id: string
          size_bytes: number
          tenant_id?: string
        }
        Update: {
          categoria?: string
          content_type?: string
          created_at?: string
          criado_por?: string
          descricao?: string | null
          id?: string
          nome_arquivo?: string
          object_path?: string
          ordem_servico_id?: string
          size_bytes?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ordem_anexos_ordem_servico_id_fkey"
            columns: ["ordem_servico_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "ordem_anexos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ordens_servico: {
        Row: {
          agendamento_id: string | null
          atendente_id: string | null
          capacidade_excecao: boolean
          capacidade_limite_snapshot: number | null
          capacidade_reservada: number
          cliente_id: string
          condicao_pagamento: string | null
          condicoes_comerciais: Json | null
          created_at: string
          data_entrega: string | null
          data_previsao_entrega: string | null
          data_retirada: string
          delivery_distancia_km_snapshot: number | null
          delivery_modelo_snapshot: string | null
          delivery_taxa_base_snapshot: number | null
          delivery_taxa_km_snapshot: number | null
          endereco_atendimento_snapshot: Json
          entrega_modalidade: string
          forma_pagamento: string | null
          id: string
          motorista_id: string | null
          numero: string
          observacoes: string | null
          operation_type: Database["public"]["Enums"]["operation_type"] | null
          origem: string
          pago_na_entrada: boolean | null
          pdv_idempotency_key: string | null
          pdv_request_hash: string | null
          percentual_urgencia: number | null
          prioridade: string | null
          recebimento_modalidade: string
          status: string
          status_logistica: string
          status_pagamento: string | null
          status_qualidade: string
          tabela_preco_tipo_snapshot: string
          taxa_entrega: number
          tenant_id: string
          unidade_id: string | null
          updated_at: string
          urgente: boolean | null
          valor_acrescimo_express: number
          valor_desconto: number | null
          valor_pago: number | null
          valor_total: number | null
          veiculo_id: string | null
        }
        Insert: {
          agendamento_id?: string | null
          atendente_id?: string | null
          capacidade_excecao?: boolean
          capacidade_limite_snapshot?: number | null
          capacidade_reservada?: number
          cliente_id: string
          condicao_pagamento?: string | null
          condicoes_comerciais?: Json | null
          created_at?: string
          data_entrega?: string | null
          data_previsao_entrega?: string | null
          data_retirada?: string
          delivery_distancia_km_snapshot?: number | null
          delivery_modelo_snapshot?: string | null
          delivery_taxa_base_snapshot?: number | null
          delivery_taxa_km_snapshot?: number | null
          endereco_atendimento_snapshot?: Json
          entrega_modalidade?: string
          forma_pagamento?: string | null
          id?: string
          motorista_id?: string | null
          numero: string
          observacoes?: string | null
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          origem?: string
          pago_na_entrada?: boolean | null
          pdv_idempotency_key?: string | null
          pdv_request_hash?: string | null
          percentual_urgencia?: number | null
          prioridade?: string | null
          recebimento_modalidade?: string
          status?: string
          status_logistica?: string
          status_pagamento?: string | null
          status_qualidade?: string
          tabela_preco_tipo_snapshot?: string
          taxa_entrega?: number
          tenant_id?: string
          unidade_id?: string | null
          updated_at?: string
          urgente?: boolean | null
          valor_acrescimo_express?: number
          valor_desconto?: number | null
          valor_pago?: number | null
          valor_total?: number | null
          veiculo_id?: string | null
        }
        Update: {
          agendamento_id?: string | null
          atendente_id?: string | null
          capacidade_excecao?: boolean
          capacidade_limite_snapshot?: number | null
          capacidade_reservada?: number
          cliente_id?: string
          condicao_pagamento?: string | null
          condicoes_comerciais?: Json | null
          created_at?: string
          data_entrega?: string | null
          data_previsao_entrega?: string | null
          data_retirada?: string
          delivery_distancia_km_snapshot?: number | null
          delivery_modelo_snapshot?: string | null
          delivery_taxa_base_snapshot?: number | null
          delivery_taxa_km_snapshot?: number | null
          endereco_atendimento_snapshot?: Json
          entrega_modalidade?: string
          forma_pagamento?: string | null
          id?: string
          motorista_id?: string | null
          numero?: string
          observacoes?: string | null
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          origem?: string
          pago_na_entrada?: boolean | null
          pdv_idempotency_key?: string | null
          pdv_request_hash?: string | null
          percentual_urgencia?: number | null
          prioridade?: string | null
          recebimento_modalidade?: string
          status?: string
          status_logistica?: string
          status_pagamento?: string | null
          status_qualidade?: string
          tabela_preco_tipo_snapshot?: string
          taxa_entrega?: number
          tenant_id?: string
          unidade_id?: string | null
          updated_at?: string
          urgente?: boolean | null
          valor_acrescimo_express?: number
          valor_desconto?: number | null
          valor_pago?: number | null
          valor_total?: number | null
          veiculo_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ordens_servico_atendente_id_fkey"
            columns: ["atendente_id"]
            isOneToOne: false
            referencedRelation: "funcionarios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordens_servico_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordens_servico_motorista_id_fkey"
            columns: ["motorista_id"]
            isOneToOne: false
            referencedRelation: "motoristas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordens_servico_unidade_id_fkey"
            columns: ["unidade_id"]
            isOneToOne: false
            referencedRelation: "unidades"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordens_servico_veiculo_id_fkey"
            columns: ["veiculo_id"]
            isOneToOne: false
            referencedRelation: "veiculos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_2588cd1c364cf512a021"
            columns: ["cliente_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_4931815616fab988ae16"
            columns: ["veiculo_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "veiculos"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_910788cbb51410258486"
            columns: ["motorista_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "motoristas"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "ordens_servico_agendamento_id_tenant_fk"
            columns: ["agendamento_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "agendamentos"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      paradas_rota: {
        Row: {
          agendamento_id: string | null
          assinatura_url: string | null
          atualizado_por: string | null
          cliente_id: string | null
          created_at: string
          endereco_snapshot: Json
          entrega_id: string | null
          foto_comprovante_url: string | null
          hora_chegada: string | null
          hora_saida: string | null
          id: string
          janela_fim: string | null
          janela_inicio: string | null
          motivo_nao_entrega: string | null
          observacoes: string | null
          ordem: number
          ordem_servico_id: string | null
          reagendada_para: string | null
          recebedor_documento: string | null
          recebedor_nome: string | null
          rota_id: string
          status: string
          tenant_id: string
          tentativas: number
          tipo: string
          updated_at: string
          versao: number
        }
        Insert: {
          agendamento_id?: string | null
          assinatura_url?: string | null
          atualizado_por?: string | null
          cliente_id?: string | null
          created_at?: string
          endereco_snapshot?: Json
          entrega_id?: string | null
          foto_comprovante_url?: string | null
          hora_chegada?: string | null
          hora_saida?: string | null
          id?: string
          janela_fim?: string | null
          janela_inicio?: string | null
          motivo_nao_entrega?: string | null
          observacoes?: string | null
          ordem: number
          ordem_servico_id?: string | null
          reagendada_para?: string | null
          recebedor_documento?: string | null
          recebedor_nome?: string | null
          rota_id: string
          status?: string
          tenant_id?: string
          tentativas?: number
          tipo: string
          updated_at?: string
          versao?: number
        }
        Update: {
          agendamento_id?: string | null
          assinatura_url?: string | null
          atualizado_por?: string | null
          cliente_id?: string | null
          created_at?: string
          endereco_snapshot?: Json
          entrega_id?: string | null
          foto_comprovante_url?: string | null
          hora_chegada?: string | null
          hora_saida?: string | null
          id?: string
          janela_fim?: string | null
          janela_inicio?: string | null
          motivo_nao_entrega?: string | null
          observacoes?: string | null
          ordem?: number
          ordem_servico_id?: string | null
          reagendada_para?: string | null
          recebedor_documento?: string | null
          recebedor_nome?: string | null
          rota_id?: string
          status?: string
          tenant_id?: string
          tentativas?: number
          tipo?: string
          updated_at?: string
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "paradas_rota_agendamento_id_fkey"
            columns: ["agendamento_id"]
            isOneToOne: false
            referencedRelation: "agendamentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paradas_rota_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paradas_rota_entrega_id_fkey"
            columns: ["entrega_id"]
            isOneToOne: false
            referencedRelation: "entregas_pedido"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paradas_rota_ordem_servico_id_fkey"
            columns: ["ordem_servico_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paradas_rota_rota_id_fkey"
            columns: ["rota_id"]
            isOneToOne: false
            referencedRelation: "rotas_entrega"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_2f667e574af112e0ff93"
            columns: ["rota_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "rotas_entrega"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_3599d90aca3bc8259764"
            columns: ["cliente_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_773a24ad0e90f6166045"
            columns: ["agendamento_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "agendamentos"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_c4f403b785df85907267"
            columns: ["ordem_servico_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      pdv_capacidade_configuracoes: {
        Row: {
          area: string
          ativo: boolean
          created_at: string
          id: string
          limite_carga: number
          tenant_id: string
          updated_at: string
        }
        Insert: {
          area: string
          ativo?: boolean
          created_at?: string
          id?: string
          limite_carga: number
          tenant_id: string
          updated_at?: string
        }
        Update: {
          area?: string
          ativo?: boolean
          created_at?: string
          id?: string
          limite_carga?: number
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pdv_capacidade_configuracoes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      pdv_capacidades_diarias: {
        Row: {
          area: string
          ativo: boolean
          created_at: string
          data: string
          id: string
          limite_carga: number
          tenant_id: string
          updated_at: string
        }
        Insert: {
          area: string
          ativo?: boolean
          created_at?: string
          data: string
          id?: string
          limite_carga: number
          tenant_id: string
          updated_at?: string
        }
        Update: {
          area?: string
          ativo?: boolean
          created_at?: string
          data?: string
          id?: string
          limite_carga?: number
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pdv_capacidades_diarias_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      pdv_cash_operation_requests: {
        Row: {
          created_at: string
          id: string
          idempotency_key: string
          operation: string
          result: Json
          tenant_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          idempotency_key: string
          operation: string
          result?: Json
          tenant_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          idempotency_key?: string
          operation?: string
          result?: Json
          tenant_id?: string
        }
        Relationships: []
      }
      pdv_credit_accounts: {
        Row: {
          balance: number
          client_id: string
          created_at: string
          id: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          balance?: number
          client_id: string
          created_at?: string
          id?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          balance?: number
          client_id?: string
          created_at?: string
          id?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pdv_credit_accounts_client_tenant_fk"
            columns: ["client_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      pdv_credit_ledger: {
        Row: {
          amount: number
          amount_received: number | null
          authorization_code: string | null
          balance_after: number
          card_brand: string | null
          cash_register_id: string
          change_amount: number
          client_id: string
          created_at: string
          created_by: string
          entry_type: string
          id: string
          idempotency_key: string
          nsu: string | null
          order_id: string | null
          payment_id: string | null
          payment_method: string | null
          reason: string
          tenant_id: string
        }
        Insert: {
          amount: number
          amount_received?: number | null
          authorization_code?: string | null
          balance_after: number
          card_brand?: string | null
          cash_register_id: string
          change_amount?: number
          client_id: string
          created_at?: string
          created_by: string
          entry_type: string
          id?: string
          idempotency_key: string
          nsu?: string | null
          order_id?: string | null
          payment_id?: string | null
          payment_method?: string | null
          reason: string
          tenant_id: string
        }
        Update: {
          amount?: number
          amount_received?: number | null
          authorization_code?: string | null
          balance_after?: number
          card_brand?: string | null
          cash_register_id?: string
          change_amount?: number
          client_id?: string
          created_at?: string
          created_by?: string
          entry_type?: string
          id?: string
          idempotency_key?: string
          nsu?: string | null
          order_id?: string | null
          payment_id?: string | null
          payment_method?: string | null
          reason?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pdv_credit_ledger_cash_tenant_fk"
            columns: ["cash_register_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "caixas"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "pdv_credit_ledger_client_tenant_fk"
            columns: ["client_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "pdv_credit_ledger_order_tenant_fk"
            columns: ["order_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "pdv_credit_ledger_payment_tenant_fk"
            columns: ["payment_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "pdv_pagamentos"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      pdv_pagamentos: {
        Row: {
          asaas_charge_id: string | null
          bandeira: string | null
          caixa_id: string | null
          cancelado_em: string | null
          cliente_id: string
          codigo_autorizacao: string | null
          confirmado_em: string | null
          created_at: string
          criado_por: string | null
          id: string
          idempotency_key: string
          metadata: Json
          metodo: string
          momento: string
          nsu: string | null
          operation_type: Database["public"]["Enums"]["operation_type"] | null
          ordem_servico_id: string
          parcelas: number
          provedor: string
          provedor_pagamento_id: string | null
          status: string
          status_provedor: string | null
          tenant_id: string
          troco: number
          updated_at: string
          valor: number
          valor_recebido: number | null
        }
        Insert: {
          asaas_charge_id?: string | null
          bandeira?: string | null
          caixa_id?: string | null
          cancelado_em?: string | null
          cliente_id: string
          codigo_autorizacao?: string | null
          confirmado_em?: string | null
          created_at?: string
          criado_por?: string | null
          id?: string
          idempotency_key: string
          metadata?: Json
          metodo: string
          momento?: string
          nsu?: string | null
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          ordem_servico_id: string
          parcelas?: number
          provedor: string
          provedor_pagamento_id?: string | null
          status?: string
          status_provedor?: string | null
          tenant_id?: string
          troco?: number
          updated_at?: string
          valor: number
          valor_recebido?: number | null
        }
        Update: {
          asaas_charge_id?: string | null
          bandeira?: string | null
          caixa_id?: string | null
          cancelado_em?: string | null
          cliente_id?: string
          codigo_autorizacao?: string | null
          confirmado_em?: string | null
          created_at?: string
          criado_por?: string | null
          id?: string
          idempotency_key?: string
          metadata?: Json
          metodo?: string
          momento?: string
          nsu?: string | null
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          ordem_servico_id?: string
          parcelas?: number
          provedor?: string
          provedor_pagamento_id?: string | null
          status?: string
          status_provedor?: string | null
          tenant_id?: string
          troco?: number
          updated_at?: string
          valor?: number
          valor_recebido?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "pdv_pagamentos_asaas_charge_id_fkey"
            columns: ["asaas_charge_id"]
            isOneToOne: false
            referencedRelation: "asaas_charges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pdv_pagamentos_caixa_id_fkey"
            columns: ["caixa_id"]
            isOneToOne: false
            referencedRelation: "caixas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pdv_pagamentos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pdv_pagamentos_ordem_servico_id_fkey"
            columns: ["ordem_servico_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_7faf55f0e7b97835c805"
            columns: ["asaas_charge_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "asaas_charges"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_a6f87facc22c25773ce1"
            columns: ["cliente_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_a7e4d33da74480a55862"
            columns: ["caixa_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "caixas"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_d5341f2f287f44dcc7a9"
            columns: ["ordem_servico_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      pdv_posicoes_armazenamento: {
        Row: {
          area: string
          ativo: boolean
          codigo: string
          created_at: string
          id: string
          nome_exibicao: string
          ordem: number
          tenant_id: string
          tipo: string
          updated_at: string
        }
        Insert: {
          area: string
          ativo?: boolean
          codigo: string
          created_at?: string
          id?: string
          nome_exibicao: string
          ordem?: number
          tenant_id: string
          tipo: string
          updated_at?: string
        }
        Update: {
          area?: string
          ativo?: boolean
          codigo?: string
          created_at?: string
          id?: string
          nome_exibicao?: string
          ordem?: number
          tenant_id?: string
          tipo?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pdv_posicoes_armazenamento_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      pdv_regras_comerciais: {
        Row: {
          area: string
          created_at: string
          delivery_fee_base: number
          delivery_fee_per_km: number
          delivery_pricing_model: string
          id: string
          percentual_urgencia: number
          taxa_entrega_padrao: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          area: string
          created_at?: string
          delivery_fee_base?: number
          delivery_fee_per_km?: number
          delivery_pricing_model?: string
          id?: string
          percentual_urgencia?: number
          taxa_entrega_padrao?: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          area?: string
          created_at?: string
          delivery_fee_base?: number
          delivery_fee_per_km?: number
          delivery_pricing_model?: string
          id?: string
          percentual_urgencia?: number
          taxa_entrega_padrao?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pdv_regras_comerciais_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      pedido_compra_itens: {
        Row: {
          custo_unitario: number
          descricao: string
          estoque_produto_id: string
          id: string
          pedido_compra_id: string
          quantidade_devolvida: number
          quantidade_recebida: number
          quantidade_solicitada: number
          tenant_id: string
          unidade: string
          valor_total: number | null
        }
        Insert: {
          custo_unitario: number
          descricao: string
          estoque_produto_id: string
          id?: string
          pedido_compra_id: string
          quantidade_devolvida?: number
          quantidade_recebida?: number
          quantidade_solicitada: number
          tenant_id: string
          unidade: string
          valor_total?: number | null
        }
        Update: {
          custo_unitario?: number
          descricao?: string
          estoque_produto_id?: string
          id?: string
          pedido_compra_id?: string
          quantidade_devolvida?: number
          quantidade_recebida?: number
          quantidade_solicitada?: number
          tenant_id?: string
          unidade?: string
          valor_total?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "pedido_compra_itens_estoque_produto_id_tenant_id_fkey"
            columns: ["estoque_produto_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "estoque_produtos"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "pedido_compra_itens_pedido_compra_id_tenant_id_fkey"
            columns: ["pedido_compra_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "pedidos_compra"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      pedido_compra_operacoes: {
        Row: {
          created_at: string
          id: string
          idempotency_key: string
          operation: string
          request_data: Json
          result: Json
          tenant_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          idempotency_key: string
          operation: string
          request_data: Json
          result: Json
          tenant_id: string
        }
        Update: {
          created_at?: string
          id?: string
          idempotency_key?: string
          operation?: string
          request_data?: Json
          result?: Json
          tenant_id?: string
        }
        Relationships: []
      }
      pedidos_compra: {
        Row: {
          aprovado_em: string | null
          cancelado_em: string | null
          cancelamento_motivo: string | null
          created_at: string
          criado_por: string
          data_pedido: string
          fornecedor_id: string
          id: string
          numero: number
          observacoes: string | null
          prazo_pagamento_dias: number
          previsao_entrega: string | null
          status: string
          tenant_id: string
          updated_at: string
          valor_total: number
          versao: number
        }
        Insert: {
          aprovado_em?: string | null
          cancelado_em?: string | null
          cancelamento_motivo?: string | null
          created_at?: string
          criado_por: string
          data_pedido?: string
          fornecedor_id: string
          id?: string
          numero?: number
          observacoes?: string | null
          prazo_pagamento_dias?: number
          previsao_entrega?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
          valor_total?: number
          versao?: number
        }
        Update: {
          aprovado_em?: string | null
          cancelado_em?: string | null
          cancelamento_motivo?: string | null
          created_at?: string
          criado_por?: string
          data_pedido?: string
          fornecedor_id?: string
          id?: string
          numero?: number
          observacoes?: string | null
          prazo_pagamento_dias?: number
          previsao_entrega?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
          valor_total?: number
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "pedidos_compra_fornecedor_id_tenant_id_fkey"
            columns: ["fornecedor_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "pedidos_compra_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_administrators: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          revoked_at: string | null
          revoked_by: string | null
          user_id: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          user_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          user_id?: string
        }
        Relationships: []
      }
      portal_config: {
        Row: {
          cor_primaria: string | null
          created_at: string | null
          id: string
          logo_url: string | null
          modulos_visiveis: Json | null
          portal_ativo: boolean | null
          tenant_id: string
          texto_boas_vindas: string | null
          updated_at: string | null
        }
        Insert: {
          cor_primaria?: string | null
          created_at?: string | null
          id?: string
          logo_url?: string | null
          modulos_visiveis?: Json | null
          portal_ativo?: boolean | null
          tenant_id?: string
          texto_boas_vindas?: string | null
          updated_at?: string | null
        }
        Update: {
          cor_primaria?: string | null
          created_at?: string | null
          id?: string
          logo_url?: string | null
          modulos_visiveis?: Json | null
          portal_ativo?: boolean | null
          tenant_id?: string
          texto_boas_vindas?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      portal_rate_limits: {
        Row: {
          client_hash: string
          code_hash: string
          id: string
          request_count: number
          tenant_id: string
          window_started_at: string
        }
        Insert: {
          client_hash: string
          code_hash: string
          id?: string
          request_count?: number
          tenant_id: string
          window_started_at?: string
        }
        Update: {
          client_hash?: string
          code_hash?: string
          id?: string
          request_count?: number
          tenant_id?: string
          window_started_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "portal_rate_limits_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      precos_especiais: {
        Row: {
          cliente_id: string
          created_at: string
          id: string
          preco_especial: number
          produto_id: string
          tenant_id: string
          tipo: string | null
          updated_at: string
        }
        Insert: {
          cliente_id: string
          created_at?: string
          id?: string
          preco_especial: number
          produto_id: string
          tenant_id?: string
          tipo?: string | null
          updated_at?: string
        }
        Update: {
          cliente_id?: string
          created_at?: string
          id?: string
          preco_especial?: number
          produto_id?: string
          tenant_id?: string
          tipo?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_precos_especiais_cliente"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_precos_especiais_produto"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_37efa72864759950efea"
            columns: ["produto_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_3f756af14ee07cebdeda"
            columns: ["cliente_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      produto_operacoes: {
        Row: {
          ativo: boolean
          created_at: string
          id: string
          operation_type: Database["public"]["Enums"]["operation_type"]
          padrao: boolean
          produto_id: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          ativo?: boolean
          created_at?: string
          id?: string
          operation_type: Database["public"]["Enums"]["operation_type"]
          padrao?: boolean
          produto_id: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          created_at?: string
          id?: string
          operation_type?: Database["public"]["Enums"]["operation_type"]
          padrao?: boolean
          produto_id?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "produto_operacoes_produto_tenant_fkey"
            columns: ["produto_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "produto_operacoes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      produtos: {
        Row: {
          categoria: string | null
          codigo: string | null
          composicao: string | null
          cor: string | null
          created_at: string
          descricao: string | null
          id: string
          instrucoes_especiais: string | null
          nome: string
          operation_type: Database["public"]["Enums"]["operation_type"] | null
          peso_medio_kg: number | null
          porte: string | null
          preco: number
          processo_lavagem: string | null
          requer_secadora: boolean | null
          status: string
          tabelas_preco: string[]
          temperatura_maxima: number | null
          tempo_processo_min: number | null
          tenant_id: string
          unidade: string | null
          unidade_id: string | null
          unidade_negocio: string
          updated_at: string
        }
        Insert: {
          categoria?: string | null
          codigo?: string | null
          composicao?: string | null
          cor?: string | null
          created_at?: string
          descricao?: string | null
          id?: string
          instrucoes_especiais?: string | null
          nome: string
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          peso_medio_kg?: number | null
          porte?: string | null
          preco?: number
          processo_lavagem?: string | null
          requer_secadora?: boolean | null
          status?: string
          tabelas_preco?: string[]
          temperatura_maxima?: number | null
          tempo_processo_min?: number | null
          tenant_id?: string
          unidade?: string | null
          unidade_id?: string | null
          unidade_negocio?: string
          updated_at?: string
        }
        Update: {
          categoria?: string | null
          codigo?: string | null
          composicao?: string | null
          cor?: string | null
          created_at?: string
          descricao?: string | null
          id?: string
          instrucoes_especiais?: string | null
          nome?: string
          operation_type?: Database["public"]["Enums"]["operation_type"] | null
          peso_medio_kg?: number | null
          porte?: string | null
          preco?: number
          processo_lavagem?: string | null
          requer_secadora?: boolean | null
          status?: string
          tabelas_preco?: string[]
          temperatura_maxima?: number | null
          tempo_processo_min?: number | null
          tenant_id?: string
          unidade?: string | null
          unidade_id?: string | null
          unidade_negocio?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "produtos_unidade_id_fkey"
            columns: ["unidade_id"]
            isOneToOne: false
            referencedRelation: "unidades"
            referencedColumns: ["id"]
          },
        ]
      }
      qualidade_movimentos: {
        Row: {
          created_at: string
          funcionario_id: string | null
          id: string
          idempotency_key: string
          item_id: string
          motivo: string | null
          nova_previsao: string | null
          ordem_servico_id: string
          origem: string
          quantidade: number
          resultado: string
          tenant_id: string
        }
        Insert: {
          created_at?: string
          funcionario_id?: string | null
          id?: string
          idempotency_key: string
          item_id: string
          motivo?: string | null
          nova_previsao?: string | null
          ordem_servico_id: string
          origem: string
          quantidade: number
          resultado: string
          tenant_id: string
        }
        Update: {
          created_at?: string
          funcionario_id?: string | null
          id?: string
          idempotency_key?: string
          item_id?: string
          motivo?: string | null
          nova_previsao?: string | null
          ordem_servico_id?: string
          origem?: string
          quantidade?: number
          resultado?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "qualidade_movimentos_funcionario_id_fkey"
            columns: ["funcionario_id"]
            isOneToOne: false
            referencedRelation: "funcionarios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "qualidade_movimentos_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "itens_ordem_servico"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "qualidade_movimentos_ordem_servico_id_fkey"
            columns: ["ordem_servico_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id"]
          },
        ]
      }
      recebimento_compra_itens: {
        Row: {
          custo_unitario: number
          estoque_produto_id: string
          id: string
          pedido_item_id: string
          quantidade: number
          quantidade_devolvida: number
          recebimento_id: string
          tenant_id: string
          valor_total: number | null
        }
        Insert: {
          custo_unitario: number
          estoque_produto_id: string
          id?: string
          pedido_item_id: string
          quantidade: number
          quantidade_devolvida?: number
          recebimento_id: string
          tenant_id: string
          valor_total?: number | null
        }
        Update: {
          custo_unitario?: number
          estoque_produto_id?: string
          id?: string
          pedido_item_id?: string
          quantidade?: number
          quantidade_devolvida?: number
          recebimento_id?: string
          tenant_id?: string
          valor_total?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "recebimento_compra_itens_estoque_produto_id_tenant_id_fkey"
            columns: ["estoque_produto_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "estoque_produtos"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "recebimento_compra_itens_pedido_item_id_tenant_id_fkey"
            columns: ["pedido_item_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "pedido_compra_itens"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "recebimento_compra_itens_recebimento_id_tenant_id_fkey"
            columns: ["recebimento_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "recebimentos_compra"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      recebimentos_compra: {
        Row: {
          conta_pagar_id: string | null
          created_at: string
          criado_por: string
          data_recebimento: string
          documento_fornecedor: string | null
          estoque_local_id: string
          id: string
          pedido_compra_id: string
          tenant_id: string
          valor_total: number
        }
        Insert: {
          conta_pagar_id?: string | null
          created_at?: string
          criado_por: string
          data_recebimento: string
          documento_fornecedor?: string | null
          estoque_local_id: string
          id?: string
          pedido_compra_id: string
          tenant_id: string
          valor_total?: number
        }
        Update: {
          conta_pagar_id?: string | null
          created_at?: string
          criado_por?: string
          data_recebimento?: string
          documento_fornecedor?: string | null
          estoque_local_id?: string
          id?: string
          pedido_compra_id?: string
          tenant_id?: string
          valor_total?: number
        }
        Relationships: [
          {
            foreignKeyName: "recebimentos_compra_conta_pagar_id_tenant_id_fkey"
            columns: ["conta_pagar_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "contas_pagar"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "recebimentos_compra_estoque_local_id_tenant_id_fkey"
            columns: ["estoque_local_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "estoque_locais"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "recebimentos_compra_pedido_compra_id_tenant_id_fkey"
            columns: ["pedido_compra_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "pedidos_compra"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      rol_configuracoes: {
        Row: {
          assinatura_cliente: boolean | null
          bloco: boolean | null
          cnpj: string | null
          cor_primaria: string | null
          cor_secundaria: string | null
          created_at: string
          email: string | null
          endereco: string | null
          exibir_fidelidade: boolean
          exibir_logo: boolean | null
          fonte_principal: string | null
          id: string
          largura_papel: string | null
          linha_desconto: boolean | null
          logo_url: string | null
          margem_lateral: number | null
          margem_superior: number | null
          nome_completo: string | null
          nome_curto: string
          observacoes: boolean | null
          previsao_entrega: boolean | null
          slogan: string | null
          tamanho_item: number | null
          tamanho_nome: number | null
          tamanho_total: number | null
          telefone: string | null
          tenant_id: string
          texto_rodape: string | null
          tipo_impressora: string | null
          tipo_preco: boolean | null
          updated_at: string
        }
        Insert: {
          assinatura_cliente?: boolean | null
          bloco?: boolean | null
          cnpj?: string | null
          cor_primaria?: string | null
          cor_secundaria?: string | null
          created_at?: string
          email?: string | null
          endereco?: string | null
          exibir_fidelidade?: boolean
          exibir_logo?: boolean | null
          fonte_principal?: string | null
          id?: string
          largura_papel?: string | null
          linha_desconto?: boolean | null
          logo_url?: string | null
          margem_lateral?: number | null
          margem_superior?: number | null
          nome_completo?: string | null
          nome_curto?: string
          observacoes?: boolean | null
          previsao_entrega?: boolean | null
          slogan?: string | null
          tamanho_item?: number | null
          tamanho_nome?: number | null
          tamanho_total?: number | null
          telefone?: string | null
          tenant_id?: string
          texto_rodape?: string | null
          tipo_impressora?: string | null
          tipo_preco?: boolean | null
          updated_at?: string
        }
        Update: {
          assinatura_cliente?: boolean | null
          bloco?: boolean | null
          cnpj?: string | null
          cor_primaria?: string | null
          cor_secundaria?: string | null
          created_at?: string
          email?: string | null
          endereco?: string | null
          exibir_fidelidade?: boolean
          exibir_logo?: boolean | null
          fonte_principal?: string | null
          id?: string
          largura_papel?: string | null
          linha_desconto?: boolean | null
          logo_url?: string | null
          margem_lateral?: number | null
          margem_superior?: number | null
          nome_completo?: string | null
          nome_curto?: string
          observacoes?: boolean | null
          previsao_entrega?: boolean | null
          slogan?: string | null
          tamanho_item?: number | null
          tamanho_nome?: number | null
          tamanho_total?: number | null
          telefone?: string | null
          tenant_id?: string
          texto_rodape?: string | null
          tipo_impressora?: string | null
          tipo_preco?: boolean | null
          updated_at?: string
        }
        Relationships: []
      }
      rota_operacoes: {
        Row: {
          created_at: string
          criado_por: string
          endereco_anterior: Json | null
          endereco_novo: Json | null
          id: string
          idempotency_key: string
          parada_id: string | null
          payload: Json
          request_fingerprint: string
          resultado: Json
          rota_id: string | null
          tenant_id: string
          tipo: string
        }
        Insert: {
          created_at?: string
          criado_por: string
          endereco_anterior?: Json | null
          endereco_novo?: Json | null
          id?: string
          idempotency_key: string
          parada_id?: string | null
          payload?: Json
          request_fingerprint: string
          resultado?: Json
          rota_id?: string | null
          tenant_id: string
          tipo: string
        }
        Update: {
          created_at?: string
          criado_por?: string
          endereco_anterior?: Json | null
          endereco_novo?: Json | null
          id?: string
          idempotency_key?: string
          parada_id?: string | null
          payload?: Json
          request_fingerprint?: string
          resultado?: Json
          rota_id?: string | null
          tenant_id?: string
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "rota_operacoes_parada_id_fkey"
            columns: ["parada_id"]
            isOneToOne: false
            referencedRelation: "paradas_rota"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rota_operacoes_rota_id_fkey"
            columns: ["rota_id"]
            isOneToOne: false
            referencedRelation: "rotas_entrega"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rota_operacoes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      rotas_entrega: {
        Row: {
          created_at: string
          criado_por: string | null
          data: string
          hora_retorno: string | null
          hora_saida: string | null
          id: string
          km_final: number | null
          km_inicial: number | null
          motorista_id: string | null
          observacoes: string | null
          operation_type: string | null
          status: string
          tenant_id: string
          updated_at: string
          veiculo_id: string | null
        }
        Insert: {
          created_at?: string
          criado_por?: string | null
          data?: string
          hora_retorno?: string | null
          hora_saida?: string | null
          id?: string
          km_final?: number | null
          km_inicial?: number | null
          motorista_id?: string | null
          observacoes?: string | null
          operation_type?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
          veiculo_id?: string | null
        }
        Update: {
          created_at?: string
          criado_por?: string | null
          data?: string
          hora_retorno?: string | null
          hora_saida?: string | null
          id?: string
          km_final?: number | null
          km_inicial?: number | null
          motorista_id?: string | null
          observacoes?: string | null
          operation_type?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
          veiculo_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rotas_entrega_motorista_id_fkey"
            columns: ["motorista_id"]
            isOneToOne: false
            referencedRelation: "motoristas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rotas_entrega_veiculo_id_fkey"
            columns: ["veiculo_id"]
            isOneToOne: false
            referencedRelation: "veiculos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_fk_35d0beac479f358933c8"
            columns: ["motorista_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "motoristas"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tenant_fk_6109a005af5afb9bef53"
            columns: ["veiculo_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "veiculos"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      saas_plan_catalog: {
        Row: {
          active: boolean
          code: string
          created_at: string
          description: string | null
          id: string
          max_orders_per_month: number | null
          max_users: number | null
          name: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          description?: string | null
          id?: string
          max_orders_per_month?: number | null
          max_users?: number | null
          name: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          description?: string | null
          id?: string
          max_orders_per_month?: number | null
          max_users?: number | null
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      tenant_memberships: {
        Row: {
          created_at: string
          enabled: boolean
          id: string
          is_active: boolean
          role: string
          tenant_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          enabled?: boolean
          id?: string
          is_active?: boolean
          role?: string
          tenant_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          id?: string
          is_active?: boolean
          role?: string
          tenant_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenant_memberships_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_security_settings: {
        Row: {
          id: string
          require_mfa_for_admins: boolean
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          id?: string
          require_mfa_for_admins?: boolean
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          id?: string
          require_mfa_for_admins?: boolean
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tenant_security_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_service_subscriptions: {
        Row: {
          created_at: string
          plan_id: string | null
          status: string
          status_changed_at: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          plan_id?: string | null
          status: string
          status_changed_at?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          plan_id?: string | null
          status?: string
          status_changed_at?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tenant_service_subscriptions_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "saas_plan_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_service_subscriptions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenants: {
        Row: {
          created_at: string
          id: string
          nome: string
          slug: string
          status: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          nome: string
          slug: string
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          nome?: string
          slug?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      unidades: {
        Row: {
          ativa: boolean
          codigo: string
          created_at: string
          id: string
          nome: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          ativa?: boolean
          codigo: string
          created_at?: string
          id?: string
          nome: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          ativa?: boolean
          codigo?: string
          created_at?: string
          id?: string
          nome?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "unidades_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          tenant_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          tenant_id?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          tenant_id?: string
          user_id?: string
        }
        Relationships: []
      }
      usuario_operacoes: {
        Row: {
          ativo: boolean
          created_at: string
          id: string
          operation_type: Database["public"]["Enums"]["operation_type"]
          tenant_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          ativo?: boolean
          created_at?: string
          id?: string
          operation_type: Database["public"]["Enums"]["operation_type"]
          tenant_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          ativo?: boolean
          created_at?: string
          id?: string
          operation_type?: Database["public"]["Enums"]["operation_type"]
          tenant_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "usuario_operacoes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      usuario_unidades: {
        Row: {
          ativo: boolean
          created_at: string
          id: string
          tenant_id: string
          unidade_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          ativo?: boolean
          created_at?: string
          id?: string
          tenant_id: string
          unidade_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          ativo?: boolean
          created_at?: string
          id?: string
          tenant_id?: string
          unidade_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "usuario_unidades_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "usuario_unidades_unidade_tenant_fkey"
            columns: ["unidade_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "unidades"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      veiculos: {
        Row: {
          ano: number | null
          ativo: boolean
          cor: string | null
          created_at: string
          id: string
          modelo: string
          placa: string
          tenant_id: string
          tipo: string | null
          updated_at: string
        }
        Insert: {
          ano?: number | null
          ativo?: boolean
          cor?: string | null
          created_at?: string
          id?: string
          modelo: string
          placa: string
          tenant_id?: string
          tipo?: string | null
          updated_at?: string
        }
        Update: {
          ano?: number | null
          ativo?: boolean
          cor?: string | null
          created_at?: string
          id?: string
          modelo?: string
          placa?: string
          tenant_id?: string
          tipo?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      whatsapp_instancias: {
        Row: {
          api_key_encrypted: string | null
          api_url: string | null
          created_at: string
          id: string
          nome_instancia: string
          qr_code: string | null
          status: string
          tenant_id: string
          updated_at: string
          webhook_n8n_url: string | null
        }
        Insert: {
          api_key_encrypted?: string | null
          api_url?: string | null
          created_at?: string
          id?: string
          nome_instancia?: string
          qr_code?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
          webhook_n8n_url?: string | null
        }
        Update: {
          api_key_encrypted?: string | null
          api_url?: string | null
          created_at?: string
          id?: string
          nome_instancia?: string
          qr_code?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
          webhook_n8n_url?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      v_contas_receber: {
        Row: {
          categoria_id: string | null
          centro_custo_id: string | null
          cliente_id: string | null
          cliente_nome: string | null
          created_at: string | null
          data_recebimento: string | null
          data_vencimento: string | null
          descricao: string | null
          id: string | null
          origem: string | null
          status: string | null
          valor: number | null
          valor_recebido: number | null
        }
        Relationships: []
      }
      v_fluxo_caixa: {
        Row: {
          categoria_id: string | null
          centro_custo_id: string | null
          cliente_id: string | null
          data: string | null
          descricao: string | null
          fornecedor_id: string | null
          id: string | null
          origem: string | null
          tipo: string | null
          valor: number | null
        }
        Relationships: []
      }
    }
    Functions: {
      abater_credito_cliente_pdv: {
        Args: {
          _ator: string
          _caixa_id: string
          _cliente_id: string
          _idempotency_key: string
          _motivo: string
          _tenant_id: string
          _valor: number
        }
        Returns: Json
      }
      abrir_caixa: {
        Args: {
          _idempotency_key?: string
          _identificador_caixa?: string
          _valor_abertura: number
        }
        Returns: Json
      }
      adicionar_credito_cliente_pdv: {
        Args: {
          _ator: string
          _bandeira: string
          _caixa_id: string
          _cliente_id: string
          _codigo_autorizacao: string
          _idempotency_key: string
          _metodo: string
          _nsu: string
          _tenant_id: string
          _valor: number
          _valor_recebido: number
        }
        Returns: Json
      }
      adicionar_parada_planejada: {
        Args: {
          _agendamento_id: string
          _cliente_id: string
          _idempotency_key: string
          _janela_fim: string
          _janela_inicio: string
          _observacoes: string
          _ordem_servico_id: string
          _rota_id: string
          _tipo: string
        }
        Returns: Json
      }
      ajustar_estoque_contagem: {
        Args: {
          _estoque_local_id: string
          _estoque_produto_id: string
          _idempotency_key: string
          _motivo: string
          _quantidade_contada: number
          _versao_esperada: number
        }
        Returns: Json
      }
      aplicar_credito_cliente_pdv: {
        Args: {
          _ator: string
          _caixa_id: string
          _idempotency_key: string
          _momento: string
          _ordem_servico_id: string
          _tenant_id: string
          _valor: number
        }
        Returns: Json
      }
      aplicar_reajuste_produtos_pdv: {
        Args: {
          _apenas_ativos?: boolean
          _area: string
          _percentual: number
          _produto_id?: string
        }
        Returns: Json
      }
      aprovar_pedido_compra: {
        Args: {
          _idempotency_key: string
          _pedido_id: string
          _versao_esperada: number
        }
        Returns: Json
      }
      arquivar_endereco_cliente: {
        Args: { _cliente_id: string; _endereco_id: string }
        Returns: Json
      }
      atualizar_folha_aberta: {
        Args: {
          _campo: string
          _folha_id: string
          _idempotency_key: string
          _valor: number
          _versao_observada: number
        }
        Returns: Json
      }
      avancar_etapa_producao: {
        Args: {
          _dados_formulario: Json
          _etapa_esperada: string
          _funcionario_id: string
          _itens?: Json
          _observacoes: string
          _ordem_servico_id: string
          _proxima_etapa: string
        }
        Returns: Json
      }
      buscar_clientes_pdv: {
        Args: { _area: string; _empresa: string; _termo: string }
        Returns: {
          cpf_cnpj: string
          email: string
          id: string
          nome_fantasia: string
          razao_social: string
          telefone: string
        }[]
      }
      buscar_resumos_rol_pdv: {
        Args: {
          _antes: string
          _antes_id: string
          _area: string
          _ate: string
          _atendente: string
          _busca: string
          _de: string
          _empresa: string
          _etapa: string
          _item: string
          _tipo: string
        }
        Returns: Json[]
      }
      cancelar_conta_pagar: {
        Args: {
          _conta_id: string
          _idempotency_key: string
          _motivo: string
          _versao_esperada: number
        }
        Returns: Json
      }
      cancelar_fatura: {
        Args: {
          _fatura_id: string
          _idempotency_key: string
          _motivo: string
          _versao_esperada: number
        }
        Returns: Json
      }
      cancelar_folha_aberta: {
        Args: {
          _folha_id: string
          _idempotency_key: string
          _motivo: string
          _versao_observada: number
        }
        Returns: Json
      }
      cancelar_intencao_pagamento_pdv: {
        Args: { _pagamento_id: string; _status_provedor: string }
        Returns: Json
      }
      cancelar_ordem_servico: {
        Args: { _motivo: string; _ordem_servico_id: string }
        Returns: Json
      }
      cancelar_pedido_compra: {
        Args: {
          _idempotency_key: string
          _motivo: string
          _pedido_id: string
          _versao_esperada: number
        }
        Returns: Json
      }
      claim_asaas_webhook_events: {
        Args: { _event_id?: string; _limit?: number; _tenant_id?: string }
        Returns: {
          attempt_count: number
          charge_id: string
          event_type: string
          id: string
          payload: Json
          payment_id: string
          tenant_id: string
        }[]
      }
      configurar_capacidade_pdv: {
        Args: { _area: string; _ativo?: boolean; _limite_carga: number }
        Returns: Json
      }
      configurar_capacidade_pdv_data: {
        Args: {
          _area: string
          _ativo?: boolean
          _data: string
          _limite_carga: number
        }
        Returns: Json
      }
      confirmar_retirada_agendamento: {
        Args: { _agendamento_id: string; _status_esperado: string }
        Returns: Json
      }
      consultar_avisos_fechamento_industrial: { Args: never; Returns: Json }
      consultar_avisos_insumos_visao_geral: { Args: never; Returns: Json }
      consultar_caixa_por_cliente: {
        Args: { _area: string; _fim: string; _inicio: string }
        Returns: Json
      }
      consultar_capacidade_pdv: {
        Args: { _area: string; _data: string; _tenant_id: string }
        Returns: Json
      }
      consultar_clientes_faturamento_periodo: {
        Args: {
          _area: string
          _fim: string
          _inicio: string
          _pagina?: number
          _tamanho?: number
        }
        Returns: Json
      }
      consultar_clientes_similares: {
        Args: {
          _classificacao: string
          _cliente_id: string
          _cpf_cnpj: string
          _email: string
          _razao_social: string
          _telefone: string
          _telefone2: string
        }
        Returns: Json
      }
      consultar_competencia_industrial: {
        Args: { _dia: number; _frequencia: string; _referencia?: string }
        Returns: {
          data_fechamento: string
          fim: string
          inicio: string
        }[]
      }
      consultar_conciliacao_pdv: {
        Args: { _area: string; _fim: string; _inicio: string }
        Returns: {
          cliente: string
          data_pagamento: string
          diferenca: number
          id: string
          metodo: string
          rol: string
          valor_caixa: number
          valor_esperado: number
        }[]
      }
      consultar_configuracao_capacidade_pdv_data: {
        Args: { _area: string; _data: string }
        Returns: Json
      }
      consultar_credito_cliente_pdv: {
        Args: { _ator: string; _cliente_id: string; _tenant_id: string }
        Returns: Json
      }
      consultar_dashboard_financeiro: {
        Args: { _fim: string; _inicio: string; _setor: string }
        Returns: Json
      }
      consultar_diretorio_caixas_fechados: {
        Args: {
          _busca?: string
          _diferenca?: string
          _fim_exclusivo: string
          _inicio: string
          _pagina?: number
          _tamanho_pagina?: number
        }
        Returns: Json
      }
      consultar_diretorio_contas_pagar: {
        Args: {
          _busca?: string
          _data_fim?: string
          _data_inicio?: string
          _pagina?: number
          _situacao?: string
          _tamanho_pagina?: number
        }
        Returns: Json
      }
      consultar_diretorio_contas_receber: {
        Args: {
          _busca?: string
          _data_fim?: string
          _data_inicio?: string
          _origem?: string
          _pagina?: number
          _situacao?: string
          _tamanho_pagina?: number
        }
        Returns: Json
      }
      consultar_diretorio_contas_receber_v2: {
        Args: {
          _area: string
          _busca?: string
          _data_fim?: string
          _data_inicio?: string
          _origem?: string
          _pagina?: number
          _situacao?: string
          _tamanho_pagina?: number
        }
        Returns: Json
      }
      consultar_diretorio_insumos: {
        Args: {
          _busca?: string
          _categoria?: string
          _pagina?: number
          _situacao?: string
          _tamanho?: number
        }
        Returns: Json
      }
      consultar_diretorio_locais_estoque: {
        Args: {
          _busca?: string
          _pagina?: number
          _situacao?: string
          _tamanho?: number
        }
        Returns: Json
      }
      consultar_diretorio_movimentacoes_estoque: {
        Args: {
          _busca?: string
          _pagina?: number
          _tamanho?: number
          _tipo?: string
        }
        Returns: Json
      }
      consultar_diretorio_pedidos_compra: {
        Args: {
          _busca?: string
          _pagina?: number
          _situacao?: string
          _tamanho?: number
        }
        Returns: Json
      }
      consultar_fatura_faturamento_por_id: {
        Args: { _area: string; _fatura_id: string }
        Returns: Json
      }
      consultar_faturas_faturamento_periodo: {
        Args: {
          _area: string
          _fim: string
          _inicio: string
          _pagina?: number
          _tamanho?: number
        }
        Returns: Json
      }
      consultar_ficha_cliente: { Args: { _cliente_id: string }; Returns: Json }
      consultar_fidelidade_pdv: {
        Args: { _ordem_servico_id: string }
        Returns: Json
      }
      consultar_fidelidade_rol: {
        Args: { _ordem_servico_id: string }
        Returns: Json
      }
      consultar_metricas_producao: {
        Args: {
          _inicio_hoje: string
          _setor: string
          _trinta_dias_atras: string
        }
        Returns: Json
      }
      consultar_ocupacao_posicoes_pdv: {
        Args: { _area: string }
        Returns: {
          itens_ocupando: number
          posicao_id: string
        }[]
      }
      consultar_pedido_compra_detalhes: {
        Args: { _pedido_id: string }
        Returns: Json
      }
      consultar_posicoes_pdv: {
        Args: { _area: string; _somente_ativas?: boolean }
        Returns: {
          area: string
          ativo: boolean
          codigo: string
          created_at: string
          id: string
          nome_exibicao: string
          ordem: number
          tenant_id: string
          tipo: string
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "pdv_posicoes_armazenamento"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      consultar_regras_comerciais_pdv: {
        Args: { _area: string }
        Returns: Json
      }
      consultar_resumo_folha_pagamento: {
        Args: { _competencia: string }
        Returns: Json
      }
      consultar_resumo_visao_geral: { Args: { _area: string }; Returns: Json }
      consultar_rols_faturamento_periodo: {
        Args: {
          _area: string
          _cliente_id: string
          _fim: string
          _inicio: string
          _pagina?: number
          _tamanho?: number
        }
        Returns: Json
      }
      consultar_saldos_local_estoque: {
        Args: {
          _busca?: string
          _estoque_local_id: string
          _pagina?: number
          _situacao?: string
          _tamanho?: number
        }
        Returns: Json
      }
      consume_portal_rate_limit: {
        Args: {
          _client_hash: string
          _code_hash: string
          _limit?: number
          _tenant_id: string
          _window_seconds?: number
        }
        Returns: boolean
      }
      cotar_entrega_edicao_rol: {
        Args: { _endereco_id: string; _ordem_servico_id: string }
        Returns: Json
      }
      criar_lancamento_portal: {
        Args: {
          _cliente_id: string
          _idempotency_key: string
          _itens: Json
          _observacoes: string
          _tenant_id: string
        }
        Returns: Json
      }
      criar_pedido_atendimento: {
        Args: {
          _caixa_id: string
          _cliente_id: string
          _criado_por: string
          _data_previsao_entrega: string
          _data_retirada: string
          _endereco_snapshot: Json
          _entrega_modalidade: string
          _idempotency_key: string
          _itens: Json
          _motorista_id: string
          _observacoes: string
          _pagamento: Json
          _percentual_urgencia: number
          _permitir_excecao_capacidade?: boolean
          _recebimento_modalidade: string
          _urgente: boolean
          _valor_desconto: number
          _veiculo_id: string
        }
        Returns: Json
      }
      criar_pedido_atendimento_v2: {
        Args: {
          _caixa_id: string
          _cliente_id: string
          _criado_por: string
          _data_previsao_entrega: string
          _data_retirada: string
          _endereco_snapshot: Json
          _entrega_modalidade: string
          _idempotency_key: string
          _itens: Json
          _motorista_id: string
          _observacoes: string
          _pagamento: Json
          _percentual_urgencia: number
          _permitir_excecao_capacidade?: boolean
          _recebimento_modalidade: string
          _taxa_entrega: number
          _urgente: boolean
          _valor_desconto: number
          _veiculo_id: string
        }
        Returns: Json
      }
      criar_rota_planejada: {
        Args: {
          _data: string
          _idempotency_key: string
          _km_inicial: number
          _motorista_id: string
          _observacoes: string
          _operacao: string
          _veiculo_id: string
        }
        Returns: Json
      }
      criar_venda_pdv: {
        Args: {
          _caixa_id: string
          _cliente_id: string
          _criado_por: string
          _data_previsao_entrega: string
          _idempotency_key: string
          _itens: Json
          _motorista_id: string
          _pagamento: Json
          _percentual_urgencia: number
          _urgente: boolean
          _valor_desconto: number
          _veiculo_id: string
        }
        Returns: Json
      }
      criar_venda_pdv_com_taxa: {
        Args: {
          _caixa_id: string
          _cliente_id: string
          _criado_por: string
          _data_previsao_entrega: string
          _idempotency_key: string
          _itens: Json
          _motorista_id: string
          _pagamento: Json
          _percentual_urgencia: number
          _taxa_entrega: number
          _urgente: boolean
          _valor_desconto: number
          _veiculo_id: string
        }
        Returns: Json
      }
      dar_baixa_rol_pdv: { Args: { _ordem_servico_id: string }; Returns: Json }
      definir_beneficio_folha: {
        Args: {
          _beneficio_id: string
          _folha_id: string
          _idempotency_key: string
          _valor: number
          _versao_folha_observada: number
        }
        Returns: Json
      }
      devolver_recebimento_compra: {
        Args: {
          _data_devolucao: string
          _estoque_local_id: string
          _idempotency_key: string
          _itens: Json
          _motivo: string
          _recebimento_id: string
          _versao_esperada: number
        }
        Returns: Json
      }
      editar_ordem_servico_pdv: {
        Args: {
          _itens: Json
          _motivo: string
          _ordem: Json
          _ordem_servico_id: string
        }
        Returns: Json
      }
      editar_pagamento_pdv: {
        Args: {
          _editado_por: string
          _motivo: string
          _novo_metodo: string
          _novo_valor: number
          _pagamento_id: string
          _tenant_id: string
        }
        Returns: Json
      }
      encerrar_contrato_industrial: {
        Args: {
          _contrato_id: string
          _idempotency_key: string
          _motivo: string
          _versao_esperada: number
        }
        Returns: Json
      }
      estornar_credito_cliente_pdv: {
        Args: {
          _estornado_por: string
          _motivo: string
          _pagamento_id: string
          _tenant_id: string
        }
        Returns: Json
      }
      estornar_pagamento_pdv: {
        Args: {
          _estornado_por: string
          _motivo: string
          _pagamento_id: string
          _tenant_id: string
        }
        Returns: Json
      }
      esvaziar_entidades: {
        Args: {
          _confirmacao?: string
          _empresa_id: string
          _entidades: string[]
          _revisao?: string
        }
        Returns: Json
      }
      entidades_exclusao_seletiva: {
        Args: { _empresa_id: string }
        Returns: string[]
      }
      listar_registros_manutencao: {
        Args: { _empresa_id: string; _tipo: string; _termo: string; _de: string | null; _ate: string | null; _pagina: number }
        Returns: { id: string; titulo: string; detalhe: string; dia: string }[]
      }
      excluir_cliente_sem_historico: {
        Args: { _cliente_id: string }
        Returns: Json
      }
      excluir_endereco_cliente: {
        Args: { _cliente_id: string; _endereco_id: string }
        Returns: Json
      }
      excluir_posicao_pdv: { Args: { _id: string }; Returns: boolean }
      excluir_lote_marcado: {
        Args: {
          _confirmacao: string
          _empresa_id: string
          _ids: string[]
          _tipo: string
        }
        Returns: number
      }
      excluir_registros_manutencao: {
        Args: {
          _confirmacao: string
          _empresa_id: string
          _ids: string[]
          _tipo: string
        }
        Returns: number
      }
      fechar_caixa: {
        Args: {
          _caixa_id: string
          _idempotency_key: string
          _observacoes: string
          _valor_conferido_cartao_credito: number
          _valor_conferido_cartao_debito: number
          _valor_conferido_pix: number
          _valor_contado_dinheiro: number
        }
        Returns: Json
      }
      fechar_caixa_auditado: {
        Args: {
          _caixa_id: string
          _idempotency_key: string
          _observacoes: string
          _valor_conferido_cartao_credito: number
          _valor_conferido_cartao_debito: number
          _valor_conferido_outros: number
          _valor_conferido_pix: number
          _valor_contado_dinheiro: number
        }
        Returns: Json
      }
      fechar_faturamento_rols: {
        Args: {
          _area: string
          _cliente_id: string
          _idempotency_key: string
          _lancamento_ids: string[]
          _observacao?: string
          _periodo_fim: string
          _periodo_inicio: string
        }
        Returns: Json
      }
      fechar_folha_competencia: {
        Args: {
          _competencia: string
          _idempotency_key: string
          _vencimento: string
        }
        Returns: Json
      }
      finalizar_rota_planejada: {
        Args: { _idempotency_key: string; _km_final: number; _rota_id: string }
        Returns: Json
      }
      gerar_folha_competencia: {
        Args: { _competencia: string; _idempotency_key: string }
        Returns: Json
      }
      get_employee_email_by_login: {
        Args: { p_login: string }
        Returns: {
          ativo: boolean
          email: string
        }[]
      }
      get_fiscal_configs_for_operations: { Args: never; Returns: Json }
      get_funcionario_for_user: { Args: { _user_id: string }; Returns: string }
      get_my_access_context: { Args: never; Returns: Json }
      get_my_security_context: { Args: never; Returns: Json }
      get_my_tenant_context: { Args: never; Returns: Json }
      has_area_access: {
        Args: { _area: string; _user_id: string }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      iniciar_rota_planejada: {
        Args: {
          _idempotency_key: string
          _km_inicial: number
          _rota_id: string
        }
        Returns: Json
      }
      listar_capacidades_pdv: { Args: never; Returns: Json }
      obter_demonstrativo_industrial: {
        Args: {
          _cliente_id: string
          _fatura_id?: string
          _periodo_fim: string
          _periodo_inicio: string
        }
        Returns: Json
      }
      obter_previa_refaturamento_industrial: {
        Args: { _fatura_id: string }
        Returns: Json
      }
      obter_resumo_caixa: { Args: { _caixa_id: string }; Returns: Json }
      permite_alterar_modalidade_rol: {
        Args: { _ordem_servico_id: string }
        Returns: boolean
      }
      platform_set_tenant_service_subscription: {
        Args: {
          _actor_id: string
          _actor_tenant_id: string
          _plan_id: string
          _status: string
          _tenant_id: string
        }
        Returns: Json
      }
      preencher_posicoes_padrao_pdv: {
        Args: { _area: string }
        Returns: number
      }
      preparar_documento_nfse: {
        Args: {
          _configuracao_fiscal_id?: string
          _descricao_servico?: string
          _fatura_id: string
          _natureza_operacao?: string
        }
        Returns: Json
      }
      processar_fila_producao: {
        Args: {
          _etapa_esperada: string
          _funcionario_id?: string
          _idempotency_key?: string
          _nova_previsao?: string
          _ocorrencia?: string
          _ordens: Json
          _proxima_etapa: string
          _recurso?: string
        }
        Returns: Json
      }
      receber_pedido_compra: {
        Args: {
          _data_recebimento: string
          _documento_fornecedor: string
          _estoque_local_id: string
          _idempotency_key: string
          _itens: Json
          _pedido_id: string
          _versao_esperada: number
        }
        Returns: Json
      }
      reconciliar_pagamento_pdv: {
        Args: {
          _asaas_charge_id: string
          _confirmado_em: string
          _evento: string
          _status_provedor: string
        }
        Returns: Json
      }
      refaturar_fatura_industrial: {
        Args: {
          _ajustes: Json
          _fatura_cancelada_id: string
          _idempotency_key: string
          _motivo: string
          _revisao: string
        }
        Returns: Json
      }
      regenerar_agendamentos_recorrentes: {
        Args: {
          _agendamentos: Json
          _cliente_id: string
          _idempotency_key: string
        }
        Returns: Json
      }
      registrar_anexo_ordem: {
        Args: {
          _categoria: string
          _descricao: string
          _nome_arquivo: string
          _object_path: string
          _ordem_servico_id: string
        }
        Returns: Json
      }
      registrar_entrega_parcial_pedido: {
        Args: {
          _autorizar_com_saldo: boolean
          _documento_recebedor: string
          _funcionario_id: string
          _idempotency_key: string
          _itens: Json
          _motivo_autorizacao_saldo: string
          _nome_recebedor: string
          _observacoes: string
          _ordem_servico_id: string
        }
        Returns: Json
      }
      registrar_evento_parada_rota: {
        Args: {
          _assinatura_url: string
          _endereco_corrigido: Json
          _entrega_id: string
          _expected_version: number
          _foto_comprovante_url: string
          _idempotency_key: string
          _motivo: string
          _parada_id: string
          _reagendada_para: string
          _recebedor_documento: string
          _recebedor_nome: string
          _tipo: string
        }
        Returns: Json
      }
      registrar_intencao_pix_pdv: {
        Args: {
          _asaas_charge_id: string
          _caixa_id: string
          _criado_por: string
          _idempotency_key: string
          _momento: string
          _ordem_servico_id: string
          _provedor_pagamento_id: string
          _status_provedor: string
        }
        Returns: Json
      }
      registrar_movimentacao_caixa: {
        Args: {
          _caixa_id: string
          _descricao: string
          _idempotency_key: string
          _tipo: string
          _valor: number
        }
        Returns: Json
      }
      registrar_movimentacao_caixa_auditada: {
        Args: {
          _caixa_id: string
          _categoria: string
          _descricao: string
          _idempotency_key: string
          _ocorrido_em: string
          _referencia: string
          _responsavel_nome: string
          _tipo: string
          _valor: number
        }
        Returns: Json
      }
      registrar_movimentacao_caixa_auditada_v2: {
        Args: {
          _caixa_id: string
          _categoria: string
          _descricao: string
          _idempotency_key: string
          _ocorrido_em: string
          _operation_type: Database["public"]["Enums"]["operation_type"]
          _referencia: string
          _responsavel_nome: string
          _tipo: string
          _valor: number
        }
        Returns: Json
      }
      registrar_movimentacao_estoque_local: {
        Args: {
          _custo_unitario: number
          _estoque_local_id: string
          _estoque_produto_id: string
          _fornecedor_id: string
          _idempotency_key: string
          _motivo: string
          _quantidade: number
          _tipo: string
        }
        Returns: Json
      }
      registrar_nfse_autorizada: {
        Args: {
          _chave_acesso: string
          _configuracao_fiscal_id: string
          _danfse_storage_path: string
          _fatura_id: string
          _idempotency_key: string
          _numero: string
          _protocolo: string
          _tenant_id: string
          _xml_storage_path: string
        }
        Returns: Json
      }
      registrar_nfse_cancelada: {
        Args: {
          _fatura_id: string
          _motivo: string
          _protocolo?: string
          _tenant_id: string
        }
        Returns: Json
      }
      registrar_ocorrencia_producao: {
        Args: {
          _etapa_esperada: string
          _funcionario_id: string
          _idempotency_key: string
          _nova_previsao: string
          _ocorrencia: string
          _ordem_ids: string[]
        }
        Returns: Json
      }
      registrar_pagamento_conta_pagar: {
        Args: {
          _conta_id: string
          _data_pagamento: string
          _forma_pagamento: string
          _idempotency_key: string
          _observacoes: string
          _referencia: string
          _valor: number
          _versao_esperada: number
        }
        Returns: Json
      }
      registrar_pagamento_fatura: {
        Args: {
          _caixa_id: string
          _data_pagamento: string
          _fatura_id: string
          _forma_pagamento: string
          _idempotency_key: string
          _observacoes: string
          _referencia: string
          _valor: number
          _versao_esperada: number
        }
        Returns: Json
      }
      registrar_pagamento_pdv: {
        Args: {
          _bandeira: string
          _caixa_id: string
          _codigo_autorizacao: string
          _criado_por: string
          _idempotency_key: string
          _metodo: string
          _momento: string
          _nsu: string
          _ordem_servico_id: string
          _parcelas: number
          _valor: number
          _valor_recebido: number
        }
        Returns: Json
      }
      registrar_pagamentos_pdv_lote: {
        Args: {
          _caixa_id: string
          _criado_por: string
          _idempotency_key: string
          _momento: string
          _ordem_servico_id: string
          _pagamentos: Json
        }
        Returns: Json
      }
      registrar_posicao_item_rol: {
        Args: { _item_id: string; _posicao_prateleira: string }
        Returns: Json
      }
      registrar_qualidade_pedido: {
        Args: {
          _funcionario_id?: string
          _idempotency_key?: string
          _movimentos: Json
          _nova_previsao?: string
          _observacoes?: string
          _ordem_servico_id: string
        }
        Returns: Json
      }
      reordenar_paradas_rota: {
        Args: { _idempotency_key: string; _parada_ids: Json; _rota_id: string }
        Returns: Json
      }
      resgatar_pontos_fidelidade_pdv: {
        Args: {
          _caixa_id: string
          _criado_por: string
          _idempotency_key: string
          _momento: string
          _ordem_servico_id: string
          _pontos: number
        }
        Returns: Json
      }
      salvar_beneficio_catalogo: {
        Args: {
          _ativo: boolean
          _beneficio_id?: string
          _cor: string
          _idempotency_key: string
          _nome: string
          _ordem: number
          _versao_observada?: number
        }
        Returns: Json
      }
      salvar_cliente: {
        Args: {
          _classificacao: string
          _cliente_id: string
          _contato: string
          _cpf_cnpj: string
          _email: string
          _inscricao_estadual: string
          _inscricao_municipal: string
          _nome_fantasia: string
          _observacoes: string
          _razao_social: string
          _regime_tributario: string
          _telefone: string
          _telefone2: string
          _tipo_pessoa: string
        }
        Returns: Json
      }
      salvar_conta_pagar: {
        Args: {
          _categoria: string
          _categoria_id: string
          _centro_custo_id: string
          _conta_id: string
          _descricao: string
          _fornecedor: string
          _fornecedor_id: string
          _idempotency_key: string
          _observacoes: string
          _valor: number
          _vencimento: string
          _versao_esperada: number
        }
        Returns: Json
      }
      salvar_contrato_industrial: {
        Args: {
          _autoriza_faturamento: boolean
          _cliente_id: string
          _contrato_id: string
          _data_fim: string
          _data_inicio: string
          _descricao: string
          _dia_fechamento: number
          _dia_vencimento: number
          _forma_pagamento: string
          _idempotency_key: string
          _itens: Json
          _observacoes: string
          _periodicidade_fechamento: string
          _regras_comerciais: string
          _valor_servico: number
          _versao_esperada: number
        }
        Returns: Json
      }
      salvar_endereco_cliente: {
        Args: {
          _bairro: string
          _cep: string
          _cidade: string
          _cliente_id: string
          _complemento: string
          _endereco_id: string
          _instrucoes: string
          _latitude: number
          _logradouro: string
          _longitude: number
          _nome: string
          _numero: string
          _pais: string
          _principal: boolean
          _tipo: string
          _uf: string
        }
        Returns: Json
      }
      salvar_estoque_local: {
        Args: {
          _ativo: boolean
          _codigo: string
          _descricao: string
          _idempotency_key: string
          _local_id: string
          _nome: string
          _versao_esperada: number
        }
        Returns: Json
      }
      salvar_pedido_compra: {
        Args: {
          _fornecedor_id: string
          _idempotency_key: string
          _itens: Json
          _observacoes: string
          _pedido_id: string
          _prazo_pagamento_dias: number
          _previsao_entrega: string
          _versao_esperada: number
        }
        Returns: Json
      }
      salvar_posicao_pdv: {
        Args: {
          _area: string
          _ativo?: boolean
          _codigo: string
          _id: string
          _nome_exibicao: string
          _ordem?: number
          _tipo: string
        }
        Returns: {
          area: string
          ativo: boolean
          codigo: string
          created_at: string
          id: string
          nome_exibicao: string
          ordem: number
          tenant_id: string
          tipo: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "pdv_posicoes_armazenamento"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      salvar_regras_comerciais_pdv: {
        Args: {
          _area: string
          _percentual_urgencia: number
          _taxa_entrega_padrao: number
        }
        Returns: Json
      }
      salvar_regras_comerciais_pdv_v2: {
        Args: {
          _area: string
          _modelo_delivery: string
          _percentual_urgencia: number
          _taxa_base_delivery: number
          _taxa_por_km: number
        }
        Returns: Json
      }
      set_admin_mfa_requirement: { Args: { _enabled: boolean }; Returns: Json }
      switch_active_tenant: { Args: { _tenant_id: string }; Returns: Json }
      transferir_estoque: {
        Args: {
          _estoque_produto_id: string
          _idempotency_key: string
          _local_destino_id: string
          _local_origem_id: string
          _motivo: string
          _quantidade: number
        }
        Returns: Json
      }
      vincular_boleto_fatura: {
        Args: {
          _charge_id: string
          _fatura_id: string
          _linha_digitavel: string
        }
        Returns: Json
      }
    }
    Enums: {
      app_role: "admin" | "operador" | "producao"
      operation_type: "industrial" | "domestico"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "operador", "producao"],
      operation_type: ["industrial", "domestico"],
    },
  },
} as const
