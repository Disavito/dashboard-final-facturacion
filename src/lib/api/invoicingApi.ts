import axios from 'axios';
import { INVOICING_API_BASE_URL, INVOICING_API_AUTH_TOKEN } from '../constants';
import { BoletaPayload, Client, InvoicingCalendarItem } from '../types/invoicing';
import { supabase } from '../supabaseClient';

const invoicingApi = axios.create({
  baseURL: INVOICING_API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
    // Mantenemos el token para la emisión de boletas (issueBoleta)
    'Authorization': `Bearer ${INVOICING_API_AUTH_TOKEN}`,
  },
});

/**
 * Emite una Boleta de Venta Electrónica.
 * @param boletaData Los datos de la boleta a enviar.
 * @returns La respuesta de la API (generalmente el CDR o estado de envío).
 */
export const issueBoleta = async (boletaData: BoletaPayload) => {
  try {
    const response = await invoicingApi.post('/boletas', boletaData);
    return response.data;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response) {
      console.error("Error al emitir boleta:", error.response.data);
      throw new Error(error.response.data.message || 'Error desconocido al comunicarse con la API de facturación.');
    }
    throw new Error('Error de red o configuración al emitir la boleta.');
  }
};

/**
 * Busca datos de un cliente por su número de documento (DNI) en la tabla socio_titulares de Supabase.
 * @param docNumber Número de documento del cliente (DNI).
 * @returns Datos del cliente mapeados a Client o null si no se encuentra.
 */
export const fetchClientByDocument = async (docNumber: string): Promise<Client | null> => {
  if (!docNumber || docNumber.length < 8) {
    return null;
  }
  
  try {
    // 1. Consultar la tabla socio_titulares por DNI
    const { data: socioData, error } = await supabase
      .from('socio_titulares')
      .select('*')
      .eq('dni', docNumber)
      .single();

    if (error && error.code !== 'PGRST116') { // PGRST116 = No rows found
      console.error("Error al buscar socio en Supabase:", error);
      throw new Error(`Error de base de datos: ${error.message}`);
    }

    if (!socioData) {
      return null; // Cliente no encontrado en la base de datos interna
    }

    // 2. Mapear los datos de SocioTitular a la estructura Client esperada por el formulario
    const clientData: Client = {
      tipo_documento: '1', // Asumimos DNI para socio_titulares
      numero_documento: socioData.dni,
      // Concatenar nombres y apellidos para la Razón Social
      razon_social: `${socioData.nombres} ${socioData.apellidoPaterno} ${socioData.apellidoMaterno}`,
      nombre_comercial: `${socioData.nombres} ${socioData.apellidoPaterno}`,
      // Priorizar dirección del DNI, si no, usar dirección de vivienda
      direccion: socioData.direccionDNI || socioData.direccionVivienda || '',
      ubigeo: socioData.ubigeo || '', 
      distrito: socioData.distritoDNI || socioData.distritoVivienda || '',
      provincia: socioData.provinciaDNI || socioData.provinciaVivienda || '',
      departamento: socioData.regionDNI || socioData.regionVivienda || '',
      telefono: socioData.celular || '',
      email: '', // Email no disponible en la tabla
    };

    return clientData;

  } catch (error) {
    console.error("Error general al buscar cliente en Supabase:", error);
    throw new Error('Error al buscar cliente en la base de datos interna.');
  }
};

/**
 * Simula la obtención de las últimas facturas/boletas para el calendario.
 */
export const fetchRecentInvoices = async (): Promise<InvoicingCalendarItem[]> => {
  // Simulación de latencia de red
  await new Promise(resolve => setTimeout(resolve, 500));

  // Datos simulados de facturación reciente
  return [
    { id: 101, type: 'Boleta', serie: 'B001-1234', clientName: 'Juan Pérez', amount: 150.00, date: '2025-07-28', status: 'Aceptado' },
    { id: 102, type: 'Factura', serie: 'F001-5678', clientName: 'Tech Solutions SAC', amount: 4500.50, date: '2025-07-27', status: 'Aceptado' },
    { id: 103, type: 'Nota Crédito', serie: 'NC01-0012', clientName: 'María Sánchez', amount: -50.00, date: '2025-07-27', status: 'Aceptado' },
    { id: 104, type: 'Boleta', serie: 'B001-1235', clientName: 'Cliente Anónimo', amount: 85.90, date: '2025-07-26', status: 'Pendiente' },
    { id: 105, type: 'Factura', serie: 'F001-5679', clientName: 'Global Corp S.A.', amount: 12000.00, date: '2025-07-25', status: 'Rechazado' },
    { id: 106, type: 'Boleta', serie: 'B001-1236', clientName: 'Pedro Gómez', amount: 25.00, date: '2025-07-25', status: 'Aceptado' },
  ];
};
