import { useForm, useFieldArray } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PlusCircle, Trash2, Loader2, Send, Search } from 'lucide-react';
import { BoletaFormValues, BoletaPayloadSchema, Client } from '@/lib/types/invoicing'; // DetalleSchema removido
import { issueBoleta, fetchClientByDocument } from '@/lib/api/invoicingApi';
import { useToast } from '@/components/ui/use-toast';
import { 
  COMPANY_ID, 
  BRANCH_ID, 
  DEFAULT_SERIE_BOLETA, 
  DEFAULT_MONEDA, 
  DEFAULT_TIPO_OPERACION, 
  DEFAULT_METODO_ENVIO, 
  DEFAULT_FORMA_PAGO, 
  DOCUMENT_TYPES, 
  IGV_AFFECTION_TYPES,
  DEFAULT_ITEM_CODE,
  DEFAULT_ITEM_DESCRIPTION,
  DEFAULT_ITEM_UNIT,
  DEFAULT_ITEM_UNIT_VALUE, // Precio Total (con IGV)
  DEFAULT_SUNAT_PRODUCT_CODE // Nuevo: Código SUNAT por defecto
} from '@/lib/constants';
import { useState, useCallback } from 'react';

// Helper para obtener la fecha actual en formato YYYY-MM-DD
const getTodayDate = () => new Date().toISOString().split('T')[0];

/**
 * Helper para calcular el valor base (sin IGV) a partir del precio total (con IGV).
 * Este cálculo es CRÍTICO para el payload de la SUNAT.
 */
const calculateBaseValue = (totalPrice: number, igvPercentage: number): number => {
  if (igvPercentage === 0) return totalPrice;
  const igvRate = igvPercentage / 100;
  // Base Value = Total Price / (1 + IGV Rate)
  const baseValue = totalPrice / (1 + igvRate);
  // Redondear a 2 decimales para precisión financiera
  return parseFloat(baseValue.toFixed(2));
};

const DEFAULT_IGV_PERCENTAGE = 18; // Porcentaje estándar para afectación '10'


// Valores por defecto para el cliente
const defaultClient: Client = {
  tipo_documento: '1', // DNI
  numero_documento: '',
  razon_social: '',
  nombre_comercial: '',
  direccion: '',
  ubigeo: '',
  distrito: '',
  provincia: '',
  departamento: '',
  telefono: '',
  email: '',
};

// Valores por defecto para el formulario
const defaultValues: BoletaFormValues = {
  serie: DEFAULT_SERIE_BOLETA,
  fecha_emision: getTodayDate(),
  moneda: DEFAULT_MONEDA,
  tipo_operacion: DEFAULT_TIPO_OPERACION,
  metodo_envio: DEFAULT_METODO_ENVIO,
  forma_pago_tipo: DEFAULT_FORMA_PAGO,
  usuario_creacion: 'admin_user', // Placeholder, ideally fetched from context
  client: defaultClient,
  detalles: [
    {
      codigo: DEFAULT_ITEM_CODE,
      descripcion: DEFAULT_ITEM_DESCRIPTION,
      unidad: DEFAULT_ITEM_UNIT,
      cantidad: 1,
      // CRÍTICO: Usamos el PRECIO TOTAL (con IGV) para la visualización en el formulario
      mto_valor_unitario: DEFAULT_ITEM_UNIT_VALUE, 
      porcentaje_igv: DEFAULT_IGV_PERCENTAGE,
      tip_afe_igv: '10',
      codigo_producto_sunat: DEFAULT_SUNAT_PRODUCT_CODE, // Nuevo default
    },
  ],
};

const BoletaForm = () => {
  const { toast } = useToast();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isClientSearching, setIsClientSearching] = useState(false);

  const form = useForm<BoletaFormValues>({
    resolver: zodResolver(BoletaPayloadSchema.omit({ company_id: true, branch_id: true })),
    defaultValues,
    mode: 'onChange',
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'detalles',
  });

  const onSubmit = async (data: BoletaFormValues) => {
    setIsSubmitting(true);
    
    // CRÍTICO: Procesar detalles para convertir el Precio Total (con IGV) 
    // ingresado en el formulario al Valor Unitario (sin IGV) requerido por la API.
    const processedDetails = data.detalles.map(d => {
      const total_price = Number(d.mto_valor_unitario); // Valor ingresado (con IGV)
      const igv_percent = Number(d.porcentaje_igv);
      const base_value = calculateBaseValue(total_price, igv_percent);

      return {
        ...d,
        cantidad: Number(d.cantidad),
        // Este es el valor que se envía a la API (sin IGV)
        mto_valor_unitario: base_value, 
        porcentaje_igv: igv_percent,
      };
    });

    // Construir el payload final incluyendo IDs fijos
    const payload = {
      ...data,
      company_id: COMPANY_ID,
      branch_id: BRANCH_ID,
      detalles: processedDetails,
      // Asegurar que los campos de texto que contienen números se manejen correctamente
    };

    try {
      const result = await issueBoleta(payload);
      
      toast({
        title: "Boleta Emitida con Éxito",
        description: `La boleta ${payload.serie} ha sido procesada. Estado: ${result.status || 'Enviado'}`,
        variant: "success",
      });
      
      // Opcional: Resetear el formulario después del éxito
      form.reset(defaultValues);

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Ocurrió un error inesperado.";
      toast({
        title: "Error de Emisión",
        description: errorMessage,
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Función para buscar cliente al salir del campo DNI
  const handleClientSearch = useCallback(async (e: React.FocusEvent<HTMLInputElement>) => {
    const docNumber = e.target.value.trim();
    const docType = form.getValues('client.tipo_documento');

    // Solo buscar si es DNI (tipo '1') y tiene la longitud mínima (8)
    if (docType !== '1' || docNumber.length < 8) {
      return;
    }

    setIsClientSearching(true);
    try {
      const clientData = await fetchClientByDocument(docNumber);

      if (clientData) {
        // Mapeo y actualización de campos según el requerimiento del usuario
        form.setValue('client.razon_social', clientData.razon_social || '', { shouldValidate: true });
        form.setValue('client.nombre_comercial', clientData.nombre_comercial || '', { shouldValidate: true });
        form.setValue('client.direccion', clientData.direccion || '', { shouldValidate: true });
        form.setValue('client.distrito', clientData.distrito || '', { shouldValidate: true });
        form.setValue('client.provincia', clientData.provincia || '', { shouldValidate: true });
        form.setValue('client.departamento', clientData.departamento || '', { shouldValidate: true });
        
        // Campos opcionales que deben quedar en blanco si no existen
        form.setValue('client.ubigeo', clientData.ubigeo || '');
        form.setValue('client.telefono', clientData.telefono || '');

        toast({
          title: "Cliente Encontrado",
          description: `Datos de ${clientData.razon_social} cargados.`,
          variant: "success",
        });
      } else {
        // Si no se encuentra, limpiamos los campos de nombre y dirección, pero mantenemos el DNI
        form.setValue('client.razon_social', '');
        form.setValue('client.nombre_comercial', '');
        form.setValue('client.direccion', '');
        form.setValue('client.distrito', '');
        form.setValue('client.provincia', '');
        form.setValue('client.departamento', '');
        form.setValue('client.ubigeo', '');
        form.setValue('client.telefono', '');

        toast({
          title: "Cliente No Encontrado",
          description: "No se encontraron datos para el documento ingresado. Por favor, complete manualmente.",
          variant: "default", // Corregido de "warning" a "default"
        });
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Error al buscar cliente.";
      toast({
        title: "Error de Búsqueda",
        description: errorMessage,
        variant: "destructive",
      });
    } finally {
      setIsClientSearching(false);
    }
  }, [form, toast]);


  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
        
        {/* SECCIÓN 1: METADATOS DE LA BOLETA */}
        <Card className="bg-surface border-primary/30 shadow-xl">
          <CardHeader>
            <CardTitle className="text-xl text-primary">Información General</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <FormField
              control={form.control}
              name="serie"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Serie</FormLabel>
                  <FormControl>
                    <Input {...field} disabled />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="fecha_emision"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Fecha de Emisión</FormLabel>
                  <FormControl>
                    <Input type="date" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="moneda"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Moneda</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Seleccione Moneda" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent className="bg-card border-border">
                      <SelectItem value="PEN">PEN - Soles</SelectItem>
                      <SelectItem value="USD">USD - Dólares</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </CardContent>
        </Card>

        {/* SECCIÓN 2: DATOS DEL CLIENTE */}
        <Card className="bg-surface border-accent/30 shadow-xl">
          <CardHeader>
            <CardTitle className="text-xl text-accent">Datos del Cliente</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <FormField
                control={form.control}
                name="client.tipo_documento"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Tipo Doc.</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Tipo Documento" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent className="bg-card border-border">
                        {DOCUMENT_TYPES.map(doc => (
                          <SelectItem key={doc.value} value={doc.value}>{doc.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="client.numero_documento"
                render={({ field }) => (
                  <FormItem className="md:col-span-2 relative">
                    <FormLabel>Número de Documento</FormLabel>
                    <FormControl>
                      <Input 
                        placeholder="Ej: 23456789" 
                        {...field} 
                        onBlur={(e) => {
                          field.onBlur(); // Ejecutar la función onBlur de RHF
                          handleClientSearch(e); // Ejecutar la búsqueda personalizada
                        }}
                        disabled={isClientSearching}
                      />
                    </FormControl>
                    {isClientSearching && (
                      <Loader2 className="absolute right-3 top-9 h-5 w-5 text-primary animate-spin" />
                    )}
                    {!isClientSearching && form.getValues('client.tipo_documento') === '1' && (
                       <Search className="absolute right-3 top-9 h-5 w-5 text-textSecondary" />
                    )}
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            
            {/* Razón Social / Nombre Completo */}
            <FormField
              control={form.control}
              name="client.razon_social"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Razón Social / Nombre Completo</FormLabel>
                  <FormControl>
                    <Input placeholder="Ej: María Sánchez" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Nombre Comercial */}
            <FormField
              control={form.control}
              name="client.nombre_comercial"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nombre Comercial (Opcional)</FormLabel>
                  <FormControl>
                    <Input placeholder="Ej: María E. Sánchez P." {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Dirección y Ubicación */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              <FormField
                control={form.control}
                name="client.departamento"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Departamento/Región</FormLabel>
                    <FormControl><Input placeholder="Lima" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="client.provincia"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Provincia</FormLabel>
                    <FormControl><Input placeholder="Lima" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="client.distrito"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Distrito</FormLabel>
                    <FormControl><Input placeholder="Miraflores" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="client.ubigeo"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Ubigeo (Opcional)</FormLabel>
                    <FormControl><Input placeholder="150101" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="client.direccion"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Dirección Completa</FormLabel>
                  <FormControl>
                    <Input placeholder="Ej: Av. Los Negocios 456" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Teléfono y Email */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <FormField
                control={form.control}
                name="client.telefono"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Teléfono/Celular (Opcional)</FormLabel>
                    <FormControl><Input placeholder="987654321" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="client.email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email (Opcional)</FormLabel>
                    <FormControl><Input placeholder="contacto@ejemplo.com" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
          </CardContent>
        </Card>

        {/* SECCIÓN 3: DETALLES DE LA VENTA */}
        <Card className="bg-surface border-secondary/30 shadow-xl">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-xl text-secondary">Detalles de Productos/Servicios</CardTitle>
            <Button 
              type="button" 
              variant="outline" 
              onClick={() => append({ 
                codigo: DEFAULT_ITEM_CODE, 
                descripcion: DEFAULT_ITEM_DESCRIPTION, 
                unidad: DEFAULT_ITEM_UNIT, 
                cantidad: 1, 
                // Usar el precio total para la visualización
                mto_valor_unitario: DEFAULT_ITEM_UNIT_VALUE, 
                porcentaje_igv: DEFAULT_IGV_PERCENTAGE, 
                tip_afe_igv: '10', 
                codigo_producto_sunat: DEFAULT_SUNAT_PRODUCT_CODE // Nuevo default
              })}
              className="text-secondary hover:bg-secondary/20 border-secondary"
            >
              <PlusCircle className="h-4 w-4 mr-2" />
              Agregar Detalle
            </Button>
          </CardHeader>
          <CardContent className="space-y-6">
            {fields.map((item, index) => (
              <div key={item.id} className="p-4 border border-border rounded-lg bg-card/50 relative space-y-4 transition-all duration-300 hover:shadow-md">
                <h4 className="text-lg font-semibold text-foreground/80">Item #{index + 1}</h4>
                
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  <FormField
                    control={form.control}
                    name={`detalles.${index}.codigo`}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Código</FormLabel>
                        <FormControl><Input {...field} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name={`detalles.${index}.unidad`}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Unidad</FormLabel>
                        <FormControl><Input {...field} placeholder="NIU, ZZ" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name={`detalles.${index}.cantidad`}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Cantidad</FormLabel>
                        <FormControl>
                          <Input 
                            type="number" 
                            {...field} 
                            onChange={e => field.onChange(parseFloat(e.target.value) || 0)}
                            min="1"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name={`detalles.${index}.mto_valor_unitario`}
                    render={({ field }) => (
                      <FormItem>
                        {/* CRÍTICO: Etiqueta actualizada para reflejar el precio total */}
                        <FormLabel>Precio Unitario (con IGV)</FormLabel>
                        <FormControl>
                          <Input 
                            type="number" 
                            step="0.01" 
                            {...field} 
                            onChange={e => field.onChange(parseFloat(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <FormField
                  control={form.control}
                  name={`detalles.${index}.descripcion`}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Descripción</FormLabel>
                      <FormControl><Textarea {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <FormField
                    control={form.control}
                    name={`detalles.${index}.tip_afe_igv`}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Afectación IGV</FormLabel>
                        <Select onValueChange={field.onChange} defaultValue={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Tipo Afectación" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent className="bg-card border-border">
                            {IGV_AFFECTION_TYPES.map(type => (
                              <SelectItem key={type.value} value={type.value}>{type.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name={`detalles.${index}.porcentaje_igv`}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>% IGV</FormLabel>
                        <FormControl>
                          <Input 
                            type="number" 
                            {...field} 
                            onChange={e => field.onChange(parseFloat(e.target.value) || 0)}
                            min="0" max="18"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name={`detalles.${index}.codigo_producto_sunat`}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Cód. Producto SUNAT</FormLabel>
                        <FormControl><Input {...field} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                {fields.length > 1 && (
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={() => remove(index)}
                    className="absolute top-2 right-2 h-8 w-8 p-0"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span className="sr-only">Eliminar detalle</span>
                  </Button>
                )}
              </div>
            ))}
            {form.formState.errors.detalles && (
              <p className="text-sm font-medium text-destructive mt-2">
                {form.formState.errors.detalles.message}
              </p>
            )}
          </CardContent>
        </Card>

        <Button 
          type="submit" 
          className="w-full py-6 text-lg font-semibold transition-all duration-300 hover:shadow-primary/50 shadow-lg"
          disabled={isSubmitting || isClientSearching || !form.formState.isValid}
        >
          {isSubmitting ? (
            <>
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              Emitiendo Boleta...
            </>
          ) : (
            <>
              <Send className="mr-2 h-5 w-5" />
              Emitir Boleta Electrónica
            </>
          )}
        </Button>
      </form>
    </Form>
  );
};

export default BoletaForm;
